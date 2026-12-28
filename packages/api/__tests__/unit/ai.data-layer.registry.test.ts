import { join } from 'node:path';
import { loadCheckContext } from '../../src/lib/ai/data-layer/check-context';
import { checkRegistry } from '../../src/lib/ai/data-layer/check-registry';
import {
  buildRegistry,
  canReadEntity,
  dataRegistry,
  findEntity,
  readableEntities,
  rowPermissionKeys,
  type DataAccess
} from '../../src/lib/ai/data-layer/registry';
import {
  ADDITIVE_PARENT_VALUES,
  CHILD_SUM_GRANTS,
  EXPLICIT_FORBIDDEN_FIELDS,
  FIELD_PERMISSIONS,
  FRESHNESS_EXEMPTIONS,
  FRESHNESS_MODELS,
  LIQUIDATION_EXEMPTIONS,
  PERMISSIONS_BY_VALUE,
  REQUIRED_FILTERS,
  ROW_GUARDS,
  THIRD_PARTY_MODELS
} from '../../src/lib/ai/data-layer/protected-fields';
import {
  agencyFieldOf,
  agencyPathOf,
  enumValues,
  modelNamed,
  resolveChildren,
  resolvePath
} from '../../src/lib/ai/data-layer/schema-metadata';
import type {
  DataChildCount,
  DataChildLatest,
  DataChildSum,
  DataColumn,
  DataEntity,
  DataExpression,
  DataFirstMatch,
  DataNotExists,
  DataRowException,
  DataTotals
} from '../../src/lib/ai/data-layer/types';
import { EXCLUDED_MODELS, schemaModels } from '../../src/services/tenant-data-export/model-registry';

const context = loadCheckContext(join(__dirname, '..', '..'));

/** Défauts d'une entité ajoutée au registre réel. */
function problemsOf(entity: DataEntity): string[] {
  const modules = dataRegistry.modules.map(module =>
    module.key === 'administration' ? { ...module, entities: [...module.entities, entity] } : module
  );
  return checkRegistry(buildRegistry(modules), context).filter(problem => problem.startsWith(`${entity.name} :`));
}

const id: DataColumn = { name: 'id', field: 'id', type: 'string', label: 'Identifiant' };
const column = (field: string, type: DataColumn['type'] = 'string', name = 'value') =>
  ({ name, field, type, label: 'Valeur' }) as DataColumn;
const entity = (model: string, extra: Partial<DataEntity> = {}): DataEntity => ({
  name: 'probe',
  model,
  label: 'Essai',
  description: 'Vue d’essai.',
  tenantPath: 'tenantId',
  feature: 'CORE',
  permissions: ['PROPERTIES_VIEW'],
  columns: [id],
  ...extra
});
const lease = (extra: Partial<DataEntity> = {}) => entity('RentalLease', { tenantPath: 'tenant_id', ...extra });

describe('registre réel', () => {
  it('est conforme au schéma, et chaque modèle est exposé, exclu avec un motif ou en attente', () => {
    expect(checkRegistry(dataRegistry, context)).toEqual([]);
  });

  it('ne laisse aucun modèle en attente', () => {
    const pending = dataRegistry.modules.flatMap(({ key, pending: models }) =>
      models.map(
        name =>
          `${name} : déclarer une vue dans src/lib/ai/data-layer/modules/${key}.ts, ou l'ajouter à ses exclusions ` +
          'avec un motif, puis le retirer de pending (data-layer/README.md).'
      )
    );
    expect(pending).toEqual([]);
  });

  it('couvre aussi les modèles que la classification de l’export ignore', () => {
    const [first, ...rest] = dataRegistry.modules;
    const { LeaseInspectionPhoto: _removed, ...exclusions } = first.exclusions;
    const trimmed = buildRegistry([{ ...first, exclusions }, ...rest]);
    // Un modèle ajouté au schéma arrive ici : le message dit quoi faire.
    expect(checkRegistry(trimmed, context)).toEqual([
      expect.stringMatching(
        /LeaseInspectionPhoto : ni exposé, ni exclu.*Déclarer une vue.*ou ajouter LeaseInspectionPhoto aux excl/
      )
    ]);
    const states = [
      ...dataRegistry.entities.map(item => item.model),
      ...Object.keys(dataRegistry.centralExclusions),
      ...dataRegistry.modules.flatMap(item => [...item.pending, ...Object.keys(item.exclusions)])
    ];
    // Exclus de l'export, donc absents de sa classification : l'assistant doit tout de même se prononcer.
    expect(
      [...Object.keys(EXCLUDED_MODELS), ...schemaModels().map(model => model.name)].filter(
        name => !states.includes(name)
      )
    ).toEqual([]);
  });

  it('refuse un modèle à la fois exclu et exposé ou en attente, et un motif vide', () => {
    const [first, ...rest] = dataRegistry.modules;
    const problems = checkRegistry(
      buildRegistry([
        // RentalLease est exposé par ce module : indépendant de ce que les autres ont déjà déclaré.
        { ...first, pending: [...first.pending, 'Message', 'Inconnu'], exclusions: { RentalLease: 'non' } },
        ...rest
      ]),
      context
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Message : à la fois exclu et en attente'),
        expect.stringContaining('modèle inconnu du schéma : Inconnu'),
        expect.stringContaining("RentalLease : motif d'exclusion trop court"),
        expect.stringContaining('RentalLease : à la fois exposé et exclu')
      ])
    );
  });
});

describe('agence', () => {
  it('ne prend pas le contact d’un lot pour une agence', () => {
    expect(agencyFieldOf(modelNamed('LotTenantAssignment'))).toBeUndefined();
    expect(agencyPathOf('LotTenantAssignment')).toEqual(['lot', 'syndicate', 'tenantId']);
    expect(problemsOf(entity('LotTenantAssignment'))).not.toEqual([]);
    const where = [{ field: 'lot.syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }] as const;
    expect(problemsOf(entity('LotTenantAssignment', { tenantPath: 'lot.syndicate.tenantId', where }))).toEqual([]);
  });

  it('refuse un chemin détourné, facultatif, faux, ou par une personne citée', () => {
    expect(problemsOf(lease({ tenantPath: 'property.tenantId' })).join()).toContain("l'agence se lit sur");
    expect(problemsOf(lease({ tenantPath: 'absent' })).join()).toContain("l'agence se lit sur");
    const assignment = (tenantPath: string) => problemsOf(entity('LotTenantAssignment', { tenantPath })).join();
    expect(assignment('contact.tenantId')).toContain('passer par la copropriété');
    expect(assignment('lot.property.tenantId')).toContain('relation facultative : SyndicateLot.property');
    expect(assignment('lot.syndicateId')).toContain("ne mène pas à un champ d'agence");
    expect(assignment('absent.tenantId')).toContain('Champ inconnu');
    expect(problemsOf(entity('PropertyVisitCollaborator', { tenantPath: 'user.id' })).join()).toContain(
      'ne prouve rien'
    );
  });
});

describe('colonnes', () => {
  it.each([
    ['absente', lease({ columns: [column('inexistant')] }), 'Champ inconnu'],
    ['du mauvais type', lease({ columns: [column('id', 'boolean')] }), 'incompatible'],
    [
      'de date rendue avec une heure',
      entity('PropertyHolding', { columns: [column('effectiveFrom', 'datetime')] }),
      "n'a pas d'heure"
    ],
    [
      'montant déclaré comme simple nombre',
      entity('Property', { columns: [column('price', 'number')] }),
      'ressemble à un montant'
    ],
    ['montant sans devise', entity('Property', { columns: [column('price', 'currency')] }), 'montant sans devise'],
    [
      'énumération incomplète',
      entity('Property', {
        columns: [{ ...column('status', 'enum'), values: [{ code: 'DRAFT', label: 'x' }] } as DataColumn]
      }),
      'libellé manquant'
    ],
    ['liste traversée', lease({ columns: [column('installments.id')] }), 'vers-un'],
    [
      'devise faite main',
      entity('Property', { columns: [column('currency', 'string', 'currency')] }),
      'ajoutée par le générateur'
    ]
  ])('refuse une colonne %s', (_case, probe, message) => {
    expect(problemsOf(probe as DataEntity).join('\n')).toContain(message);
  });

  it('refuse une devise facultative et une devise fixe sur un modèle qui porte la sienne', () => {
    const columns = [column('price', 'currency')];
    expect(problemsOf(entity('Property', { columns, currency: { fixed: 'XOF', reason: 'essai' } })).join()).toContain(
      'porte sa devise'
    );
    expect(problemsOf(entity('Property', { columns, currency: { field: 'title' } })).join()).toContain(
      "n'est pas une devise"
    );
    expect(
      problemsOf(entity('MaintenanceLogEntry', { columns: [id], currency: { field: 'currency' } })).join()
    ).toContain('sans aucun montant');
  });
});

describe('données interdites', () => {
  it.each([
    ['User', 'passwordHash'],
    ['Conversation', 'id'],
    ['Message', 'content'],
    ['PaymentGatewayConfig', 'merchantId'],
    ['AssistantTurn', 'id'],
    ['RefreshToken', 'id'],
    ['CapacityOverride', 'reason']
  ])('refuse le modèle exclu %s', (model, field) => {
    expect(problemsOf(entity(model, { columns: [column(field)] })).join()).toContain('modèle exclu');
  });

  it.each([
    ['CrmContact', 'identityDocumentNumber'],
    ['CrmContact', 'numeroPieceId'],
    ['CrmContact', 'profilePhotoUrl'],
    ['CrmContact', 'dateOfBirth'],
    ['PropertyDocument', 'filePath'],
    ['PropertyDocument', 'fileUrl'],
    ['PropertyMedia', 'fileUrl'],
    ['OnlinePaymentCheckout', 'codePaiement'],
    ['OnlinePaymentCheckout', 'checkoutUrl'],
    ['AuditLog', 'ipAddress'],
    ['AuditLog', 'userAgent'],
    ['TenantClient', 'details'],
    ['RentalPenalty', 'override_reason'],
    ['SignatureSigner', 'declineReason'],
    ['Tenant', 'logoUrl']
  ])('refuse %s.%s, y compris dans un calcul, un filtre ou une restriction', (model, field) => {
    const tenantPath = model === 'Tenant' ? 'id' : (agencyFieldOf(modelNamed(model)) ?? '');
    const forbidden = `${model}.${field} interdit`;
    const type = field === 'dateOfBirth' ? 'date' : 'string';
    expect(problemsOf(entity(model, { tenantPath, columns: [column(field, type)] })).join()).toContain(forbidden);
    const compute = { op: 'concat' as const, args: [{ field: 'id' }, { field }] };
    expect(
      problemsOf(entity(model, { tenantPath, columns: [{ name: 'v', label: 'V', type: 'string', compute }] })).join()
    ).toContain(forbidden);
    expect(problemsOf(entity(model, { tenantPath, where: [{ field, op: 'isNotNull' }] })).join()).toContain(forbidden);
    expect(
      problemsOf(
        entity(model, {
          tenantPath,
          rowRestriction: { permission: 'PROPERTIES_VIEW', orWhen: [{ field, op: 'isNull' }] }
        })
      ).join()
    ).toContain(forbidden);
  });

  it('ne laisse lire d’un compte que le nom, et l’e-mail sur la seule appartenance', () => {
    expect(problemsOf(lease({ columns: [column('primaryRenter.user.fullName')] }))).toEqual([]);
    expect(problemsOf(lease({ columns: [column('primaryRenter.user.passwordHash')] })).join()).toContain('interdit');
    expect(
      problemsOf(lease({ permissions: ['USERS_VIEW'], columns: [column('primaryRenter.user.email')] })).join()
    ).toContain('Membership');
    expect(problemsOf(entity('Membership', { columns: [column('user.email')] })).join()).toContain('USERS_VIEW');
  });

  it('laisse visible le numéro d’un compte de trésorerie : décision validée', () => {
    expect(problemsOf(entity('TreasuryAccount', { columns: [column('accountNumber')] }))).toEqual([]);
    // RIB et banque, comme à l'écran de trésorerie (GET /treasury/accounts).
    expect(
      problemsOf(
        entity('TreasuryAccount', { columns: [column('bankAccountRef'), column('bankName', 'string', 'bank_name')] })
      )
    ).toEqual([]);
  });

  it('laisse fermés l’IBAN des prélèvements et les réglages d’encaissement', () => {
    // Le schéma ne porte aucun autre IBAN : un nouveau champ devra être tranché ici.
    const ibans = schemaModels().flatMap(model =>
      model.fields.filter(field => /iban/i.test(field.name)).map(field => `${model.name}.${field.name}`)
    );
    expect(ibans).toEqual([
      'DirectDebitMandate.ibanEncrypted',
      'DirectDebitMandate.ibanBankCode',
      'DirectDebitMandate.ibanLast4'
    ]);
    for (const model of ['DirectDebitMandate', 'DirectDebitCreditor', 'ReceivingAccount', 'SyndicReceivingNumber'])
      expect(problemsOf(entity(model)).join()).toContain('modèle exclu');
    expect(
      problemsOf(
        entity('SyndicPaymentMethod', { tenantPath: 'syndicate.tenantId', columns: [column('accountRef')] })
      ).join()
    ).toContain('SyndicPaymentMethod.accountRef interdit');
  });
});

it('les listes de protection visent des modèles et des champs qui existent', () => {
  // Une faute de frappe, ou un renommage du schéma, retirerait la protection en silence.
  const paths: [string, string][] = [
    ...Object.entries(EXPLICIT_FORBIDDEN_FIELDS).flatMap(([m, fields]) => fields.map(f => [m, f] as [string, string])),
    ...Object.entries(FIELD_PERMISSIONS).flatMap(([m, rules]) =>
      rules.flatMap(rule => rule.fields.map(f => [m, f] as [string, string]))
    ),
    ...Object.entries(ROW_GUARDS).flatMap(([m, guard]) =>
      (guard.orWhen ?? []).flatMap(item => (item.field ? [[m, item.field] as [string, string]] : []))
    ),
    ...Object.entries(REQUIRED_FILTERS).flatMap(([m, rule]) =>
      [...(rule.fields ?? []), ...rule.filters.map(item => item.field)].map(f => [m, f] as [string, string])
    )
  ];
  // Absences exigées à la place d'une permission : la relation, l'état et sa valeur existent.
  const absences = Object.entries(FIELD_PERMISSIONS).flatMap(([model, rules]) =>
    rules.flatMap(rule => (rule.orWhen ?? []).flatMap(item => (item.op === 'notExists' ? [{ model, rule, item }] : [])))
  );
  expect(absences).toHaveLength(2);
  for (const { model, rule, item } of absences) {
    const { child } = resolveChildren(model, item.relation);
    expect(item.where).toHaveLength(1);
    for (const filter of item.where ?? []) {
      paths.push([child.name, filter.field]);
      expect(enumValues(resolvePath(child.name, filter.field).field.type)).toContain('value' in filter && filter.value);
    }
    expect(rule.permission).toBe('STOCK_COUNT_VALIDATE');
  }
  for (const grant of CHILD_SUM_GRANTS) {
    const { child } = resolveChildren(grant.model, grant.relation);
    paths.push(...grant.balance.map(field => [child.name, field] as [string, string]));
  }
  for (const [model, path] of paths) expect(() => resolvePath(model, path)).not.toThrow();
  for (const model of [...Object.keys(ROW_GUARDS), ...THIRD_PARTY_MODELS, ...Object.keys(FRESHNESS_MODELS)])
    expect(modelNamed(model)).toBeDefined();
  for (const [model, rule] of Object.entries(PERMISSIONS_BY_VALUE)) {
    const values = enumValues(resolvePath(model, rule.field).field.type);
    expect(values).toEqual(expect.arrayContaining(Object.keys(rule.permissions)));
  }
  const keys = [
    ...Object.values(ROW_GUARDS).map(guard => guard.permission),
    ...Object.values(FIELD_PERMISSIONS).flatMap(rules => rules.map(rule => rule.permission)),
    ...CHILD_SUM_GRANTS.map(grant => grant.permission),
    ...Object.values(PERMISSIONS_BY_VALUE).flatMap(rule => Object.values(rule.permissions))
  ];
  expect(keys.filter(key => !context.permissions.has(key))).toEqual([]);
});

describe('droits propres à un modèle', () => {
  const personal = 'PATRIMOINE_PERSONAL_VIEW';

  it('impose la restriction de lignes du patrimoine personnel, sans élargissement', () => {
    expect(problemsOf(entity('Asset')).join()).toContain('restriction de lignes');
    expect(problemsOf(entity('Asset', { rowRestriction: { permission: personal } }))).toEqual([]);
    expect(
      problemsOf(
        entity('Asset', { rowRestriction: { permission: personal, orWhen: [{ field: 'id', op: 'isNotNull' }] } })
      )
    ).not.toEqual([]);
    const loan = { permission: personal, orWhen: [{ field: 'propertyId', op: 'isNotNull' }] } as const;
    expect(problemsOf(entity('PropertyLoan', { rowRestriction: loan }))).toEqual([]);
    // Nommer l'actif par une relation contournerait la restriction de l'actif lui-même.
    expect(
      problemsOf(entity('PropertyLoan', { rowRestriction: loan, columns: [column('asset.id')] })).join()
    ).toContain('sans exception');
  });

  it('impose les permissions de champ, même à travers une relation', () => {
    const slip = (permissions: DataEntity['permissions']) =>
      problemsOf(entity('StockSlip', { permissions, columns: [column('createdBy.fullName')] })).join();
    expect(slip(['PROPERTIES_VIEW'])).toContain('STOCK_VALUES_VIEW');
    expect(slip(['STOCK_VALUES_VIEW'])).toBe('');
  });

  it('impose le filtre du journal d’audit et la permission de chaque type de signature', () => {
    const audit = entity('AuditLog', { permissions: ['TENANT_AUDIT_VIEW'] });
    expect(problemsOf(audit).join()).toContain('exige le filtre');
    expect(
      problemsOf({
        ...audit,
        where: [
          { field: 'visibility', op: 'eq', value: 'TENANT' },
          { field: 'actorType', op: 'in', values: ['USER', 'PORTAL'] }
        ]
      })
    ).toEqual([]);
    const signature = (values: string[]) =>
      problemsOf(entity('SignatureRequest', { where: [{ field: 'kind', op: 'in', values }] })).join();
    expect(signature(['MANAGEMENT_MANDATE'])).toBe('');
    expect(signature(['LEASE_CONTRACT'])).toContain('RENTAL_LEASES_VIEW');
    expect(signature(['DIRECT_DEBIT_MANDATE'])).toContain("n'est ouvert à personne");
    expect(problemsOf(entity('SignatureRequest')).join()).toContain('exige un filtre');
  });

  it('impose le marquage de la gestion pour un tiers', () => {
    const payout = entity('OwnerPayout');
    expect(problemsOf(payout).join()).toContain('thirdPartyManagement');
    expect(problemsOf({ ...payout, thirdPartyManagement: true })).toEqual([]);
  });

  it('refuse une permission inconnue, vide ou absente', () => {
    expect(problemsOf(lease({ permissions: ['INVENTEE'] })).join()).toContain('absente du catalogue');
    expect(problemsOf(lease({ permissions: [] as unknown as ['X'] })).join()).toContain('aucune permission');
    expect(context.permissions.has('TENANT_ADMIN')).toBe(false);
  });
});

describe('sommes et comptes d’enfants', () => {
  const xof = { fixed: 'XOF', reason: 'Vue d’essai en francs CFA.' } as const;
  const aggregate = (compute: DataChildSum | DataChildCount, type: 'number' | 'currency' = 'currency') =>
    ({ name: 'total', type, label: 'Total', compute }) as DataColumn;
  /** Vue qui montre le détail : sans elle, une somme n'a pas de droit de lecture. */
  const detail = (model: string, fields: string[], extra: Partial<DataEntity> = {}) =>
    entity(model, {
      name: 'detail',
      columns: fields.map((field, index) => column(field, 'number', `v${index}`)),
      ...extra
    });
  /** Défauts de `probe` dans un registre qui ne contient que les vues données. */
  const check = (probe: DataEntity, ...others: DataEntity[]) =>
    checkRegistry(
      buildRegistry([{ key: 'administration', entities: [probe, ...others], exclusions: {}, pending: [] }]),
      context
    )
      .filter(problem => problem.startsWith('probe :'))
      .join('\n');

  const lines = detail('PurchaseOrderLine', ['amount', 'quantity'], { tenantPath: 'order.tenantId' });
  const order = (node: DataChildSum | DataChildCount, type?: 'number' | 'currency', extra: Partial<DataEntity> = {}) =>
    entity('PurchaseOrder', { currency: { field: 'currency' }, columns: [aggregate(node, type)], ...extra });
  const total: DataChildSum = { op: 'sumOf', relation: 'lines', field: 'amount' };

  it('accepte une somme ou un compte que la vue du détail montre déjà', () => {
    expect(check(order(total), lines)).toBe('');
    const counted = (node: DataChildCount) => check(order(node, 'number', { currency: undefined }), lines);
    expect(counted({ op: 'countOf', relation: 'lines' })).toBe('');
    expect(counted({ op: 'countOf', relation: 'lines', field: 'quantity' })).toBe('');
    // Imbriquée dans un calcul, elle passe par les mêmes contrôles.
    const nested = (relation: string) =>
      check(
        order(total, 'currency', {
          columns: [
            {
              name: 'total',
              type: 'currency',
              label: 'Total',
              compute: { op: 'greatest', args: [{ ...total, relation }, { literal: 0 }] }
            }
          ]
        }),
        lines
      );
    expect(nested('lines')).toBe('');
    expect(nested('absente')).toContain('Champ inconnu');
  });

  it.each([
    ['une relation absente', { relation: 'absente' }, 'Champ inconnu'],
    ['une relation vers-un', { relation: 'supplier' }, "n'est pas une relation vers-plusieurs"],
    ['deux niveaux d’enfants', { relation: 'invoices.lines' }, 'vers-un'],
    ['un champ absent', { field: 'absent' }, 'Champ inconnu'],
    ['un champ d’un autre modèle', { field: 'order.version' }, "n'est pas un champ de PurchaseOrderLine"],
    ['un texte', { field: 'label' }, "ne s'additionne pas"],
    ['un filtre sur un champ absent', { where: [{ field: 'absent', op: 'isNull' }] }, 'Champ inconnu'],
    [
      'une valeur de filtre impossible',
      { where: [{ field: 'amount', op: 'eq', value: 'x' }] },
      'impossible pour amount'
    ]
  ])('refuse %s', (_case, extra, message) => {
    expect(check(order({ ...total, ...extra } as DataChildSum), lines)).toContain(message);
  });

  it('refuse un montant présenté comme un nombre, et un compte présenté comme un montant', () => {
    expect(check(order(total, 'number', { currency: undefined }), lines)).toContain('ressemble à un montant');
    expect(check(order({ op: 'countOf', relation: 'lines' }, 'currency'), lines)).toContain('incompatible');
  });

  it('refuse un modèle exclu, un champ interdit et un modèle fermé par son rattachement', () => {
    const count = (model: string, relation: string, extra: Partial<DataEntity> = {}) =>
      check(entity(model, { columns: [aggregate({ op: 'countOf', relation }, 'number')], ...extra }));
    expect(count('StockLocation', 'whatsappSessions')).toContain('StockWhatsappSession est un modèle exclu');
    expect(count('Tenant', 'memberships', { tenantPath: 'id' })).toContain('à travers Tenant');
    expect(
      check(
        entity('CrmContact', {
          columns: [
            aggregate(
              { op: 'countOf', relation: 'deals', where: [{ field: 'contact.taxId', op: 'isNotNull' }] },
              'number'
            )
          ]
        })
      )
    ).toContain('CrmContact.taxId interdit');
  });

  it('refuse une somme que ses lecteurs ne pourraient pas lire en détail', () => {
    const denied = 'en dirait plus que le détail';
    expect(check(order(total))).toContain(denied);
    expect(check(order(total), { ...lines, permissions: ['FINANCE_ACCOUNTS_READ'] })).toContain(denied);
    expect(check(order(total), { ...lines, feature: 'CONSTRUCTION' })).toContain(denied);
    expect(check(order(total), { ...lines, thirdPartyManagement: true })).toContain(denied);
    expect(check(order(total), detail('PurchaseOrderLine', ['quantity'], { tenantPath: 'order.tenantId' }))).toContain(
      denied
    );
    // Vue du détail limitée à certaines lignes : la somme doit l'être aussi.
    const kept = { field: 'label', op: 'eq', value: 'Ciment' } as const;
    expect(check(order(total), { ...lines, where: [kept] })).toContain(denied);
    expect(check(order({ ...total, where: [kept] }), { ...lines, where: [kept] })).toBe('');
    const reserved = { ...lines, rowRestriction: { permission: 'USERS_VIEW', orWhen: [kept] } };
    expect(check(order(total), reserved)).toContain(denied);
    expect(check(order({ ...total, where: [kept] }), reserved)).toBe('');
    expect(check(order(total, 'currency', { permissions: ['PROPERTIES_VIEW', 'USERS_VIEW'] }), reserved)).toBe('');
  });

  it('impose les lignes réservées et les permissions de champ du modèle enfant', () => {
    const personal = 'PATRIMOINE_PERSONAL_VIEW';
    const loans = detail('PropertyLoan', ['monthlyPayment'], {
      rowRestriction: { permission: personal, orWhen: [{ field: 'propertyId', op: 'isNotNull' }] }
    });
    const ofProperty = (where?: DataChildSum['where']) =>
      check(
        entity('Property', {
          currency: { field: 'currency' },
          columns: [
            aggregate({
              op: 'sumOf',
              relation: 'propertyLoans',
              field: 'monthlyPayment',
              where,
              currencyReason: 'Essai.'
            })
          ]
        }),
        loans
      );
    expect(ofProperty()).toContain(`exige la restriction de lignes ${personal}`);
    expect(ofProperty([{ field: 'propertyId', op: 'isNotNull' }])).toBe('');

    // Quantités et valeurs du stock : la restriction par lieu ne vaut que pour les lignes de la vue.
    const balances = detail('StockBalance', ['quantity'], {
      rowRestriction: { permission: 'STOCK_COUNT_VALIDATE', orWhen: [noOpenCount] }
    });
    const ofItem = (field: string, extra: Partial<DataEntity> = {}) =>
      check(
        entity('StockItem', {
          columns: [
            { ...aggregate({ op: 'sumOf', relation: 'balances', field }, 'number'), notMoney: 'Essai.' } as DataColumn
          ],
          ...extra
        }),
        balances
      );
    expect(ofItem('quantity')).toContain('STOCK_COUNT_VALIDATE');
    expect(ofItem('quantity', { rowRestriction: balances.rowRestriction })).toContain('STOCK_COUNT_VALIDATE');
    expect(ofItem('value')).toContain('STOCK_VALUES_VIEW');
    expect(ofItem('quantity', { permissions: ['PROPERTIES_VIEW', 'STOCK_COUNT_VALIDATE'] })).toBe('');

    // Comptage à l'aveugle : le filtre d'état s'impose aussi à une somme.
    const expected = (where?: DataChildSum['where']) =>
      check(
        entity('StockCount', {
          columns: [aggregate({ op: 'sumOf', relation: 'lines', field: 'expectedQuantity', where }, 'number')]
        }),
        detail('StockCountLine', ['expectedQuantity'], { tenantPath: 'count.tenantId' })
      );
    expect(expected()).toContain('exige le filtre');
    expect(expected([{ field: 'count.status', op: 'eq', value: 'VALIDATED' }])).toBe('');
  });

  it('exige la même devise, ou un motif', () => {
    const contract = (extra: Partial<DataChildSum> = {}, currency: DataEntity['currency'] = { field: 'currency' }) =>
      check(
        entity('ContractorContract', {
          currency,
          columns: [aggregate({ op: 'sumOf', relation: 'statements', field: 'amount', ...extra })]
        }),
        detail('ProgressStatement', ['amount'])
      );
    expect(contract()).toContain('currencyReason attendu');
    expect(contract({ currencyReason: '  ' })).toContain('currencyReason attendu');
    expect(contract({ currencyReason: 'Une situation reprend la devise de son marché.' })).toBe('');
    // Enfant sans devise : celle du parent, ou une devise fixe.
    const commission = entity('SaleCommission', {
      currency: xof,
      columns: [aggregate({ op: 'sumOf', relation: 'payments', field: 'amount' })]
    });
    expect(check(commission, detail('SaleCommissionPayment', ['amount']))).toBe('');
  });

  it('n’ouvre le solde de trésorerie que sous sa permission, net et sans aucun filtre', () => {
    const lines = (field: string) => ({ op: 'sumOf' as const, relation: 'chartOfAccount.journalLines', field });
    const treasury = (permission: string, extra: Partial<DataChildSum> = {}, given?: DataExpression) =>
      check(
        entity('TreasuryAccount', {
          currency: xof,
          permissions: [permission],
          freshness: 'OWNER_ACCOUNTS',
          columns: [
            {
              name: 'balance',
              type: 'currency',
              label: 'Solde',
              compute: given ?? {
                op: 'subtract',
                args: ['debit', 'credit'].map(field => ({ ...lines(field), ...extra }))
              }
            }
          ]
        })
      );
    expect(treasury('FINANCE_ACCOUNTS_READ')).toBe('');
    expect(treasury('PROPERTIES_VIEW')).toContain('en dirait plus');
    expect(treasury('FINANCE_ACCOUNTS_READ', { where: [{ field: 'label', op: 'eq', value: 'x' }] })).toContain(
      'en dirait plus'
    );
    // Débits seuls, crédits seuls, ou de quoi les retrouver : l'écran de trésorerie ne les montre pas.
    for (const given of [
      lines('debit'),
      lines('credit'),
      { op: 'subtract', args: [lines('credit'), lines('debit')] },
      { op: 'subtract', args: [lines('debit'), { literal: 0 }] },
      { op: 'add', args: [lines('debit'), lines('credit')] },
      { op: 'greatest', args: [{ literal: 0 }, { op: 'subtract', args: [lines('debit'), lines('credit')] }] }
    ] as DataExpression[])
      expect(treasury('FINANCE_ACCOUNTS_READ', {}, given)).toContain('en dirait plus');
  });
});

const noOpenCount: DataRowException = {
  op: 'notExists',
  relation: 'location.counts',
  where: [{ field: 'status', op: 'eq', value: 'DRAFT' }]
};

describe('lignes ouvertes par l’absence d’une ligne liée', () => {
  const balance = (orWhen?: readonly unknown[], extra: Partial<DataEntity> = {}) =>
    problemsOf(
      entity('StockBalance', {
        permissions: ['STOCK_VIEW'],
        columns: [column('quantity', 'number')],
        rowRestriction: { permission: 'STOCK_COUNT_VALIDATE', orWhen: orWhen as DataRowException[] },
        ...extra
      })
    ).join('\n');

  it('ouvre les quantités avec STOCK_VIEW, sauf les lieux en comptage', () => {
    expect(balance([noOpenCount])).toBe('');
    expect(balance()).toBe(''); // Plus strict : validateurs seulement.
    // L'ordre des clés ne compte pas ; la déclaration par permission reste acceptée.
    expect(
      balance([
        { relation: 'location.counts', where: [{ value: 'DRAFT', op: 'eq', field: 'status' }], op: 'notExists' }
      ])
    ).toBe('');
    expect(balance(undefined, { rowRestriction: undefined, permissions: ['STOCK_VIEW', 'STOCK_COUNT_VALIDATE'] })).toBe(
      ''
    );
    const movement = entity('StockMovement', {
      permissions: ['STOCK_VIEW'],
      columns: [{ ...column('quantityAfter', 'number'), totals: 'NEVER' } as DataColumn],
      rowRestriction: { permission: 'STOCK_COUNT_VALIDATE', orWhen: [noOpenCount] }
    });
    expect(problemsOf(movement)).toEqual([]);
    expect(problemsOf({ ...movement, columns: [column('valueAfter', 'number')] }).join()).toContain(
      'STOCK_VALUES_VIEW'
    );
  });

  const absence = noOpenCount as DataNotExists & { where: object[] };
  it.each([
    ['sans restriction', undefined, { rowRestriction: undefined }],
    [
      'sous une autre permission',
      [noOpenCount],
      { rowRestriction: { permission: 'STOCK_VIEW', orWhen: [noOpenCount] } }
    ],
    ['sans filtre d’état', [{ ...absence, where: undefined }], {}],
    ['sur un état qui n’aveugle pas', [{ ...absence, where: [{ field: 'status', op: 'eq', value: 'COUNTED' }] }], {}],
    [
      'avec un filtre de plus',
      [{ ...absence, where: [...absence.where, { field: 'kind', op: 'eq', value: 'REGULAR' }] }],
      {}
    ],
    ['sur une autre relation', [{ ...absence, relation: 'item.countLines', where: undefined }], {}],
    ['avec une exception de plus', [noOpenCount, { field: 'quantity', op: 'isNotNull' }], {}]
  ])('refuse les quantités %s', (_case, orWhen, extra) => {
    expect(balance(orWhen, extra as Partial<DataEntity>)).toContain('exige la permission STOCK_COUNT_VALIDATE');
  });

  it('refuse une absence mal formée, sur tout modèle', () => {
    const on = (condition: object) =>
      problemsOf(lease({ rowRestriction: { permission: 'USERS_VIEW', orWhen: [condition as DataRowException] } })).join(
        '\n'
      );
    expect(
      on({ op: 'notExists', relation: 'installments', where: [{ field: 'status', op: 'eq', value: 'DUE' }] })
    ).toBe('');
    expect(on({ op: 'notExists', relation: 'property' })).toContain('vers-plusieurs');
    expect(
      on({ op: 'notExists', relation: 'installments', where: [{ field: 'status', op: 'eq', value: 'X' }] })
    ).toContain('impossible pour status');
    // Filtre à travers une jointure, ou contradictoire : l'absence serait toujours vraie.
    expect(
      on({ op: 'notExists', relation: 'installments', where: [{ field: 'lease.status', op: 'eq', value: 'ACTIVE' }] })
    ).toContain('ne se filtre que sur les champs');
    expect(
      on({
        op: 'notExists',
        relation: 'installments',
        where: [
          { field: 'status', op: 'eq', value: 'DUE' },
          { field: 'status', op: 'eq', value: 'PAID' }
        ]
      })
    ).toContain('toujours vraie');
  });

  it('refuse les conditions qui ouvrent une ligne quand l’information manque', () => {
    const on = (condition: object) =>
      problemsOf(lease({ rowRestriction: { permission: 'USERS_VIEW', orWhen: [condition as DataRowException] } })).join(
        '\n'
      );
    // Bien d'une autre agence, ou absent : la jointure est vide, `isNull` serait vrai.
    expect(on({ field: 'property.locationZone', op: 'isNull' })).toContain('ouverte par défaut');
    expect(on({ field: 'end_date', op: 'isNull' })).toBe('');
    expect(on({ field: 'property.title', op: 'isNotNull' })).toBe('');
    // `invoice_id <> 'x'` n'est pas vrai d'un champ vide : la ligne passerait pour absente.
    const items = (filter: object) => on({ op: 'notExists', relation: 'installments', where: [filter] });
    expect(items({ field: 'currency', op: 'ne', value: 'XOF' })).toBe('');
    for (const filter of [
      { field: 'invoice_id', op: 'ne', value: 'x' },
      { field: 'invoice_id', op: 'notIn', values: ['x'] }
    ])
      expect(items(filter)).toContain('serait vraie à tort');
    expect(items({ field: 'invoice_id', op: 'eq', value: 'x' })).toBe('');
  });
});

describe('mise à jour avant lecture', () => {
  const missing = "freshness: 'OWNER_ACCOUNTS' attendu";
  const xof = { fixed: 'XOF', reason: 'Vue d’essai en francs CFA.' } as const;
  const counted = (model: string, compute: DataChildCount | DataChildSum) =>
    entity(model, { columns: [{ name: 'n', type: 'number', notMoney: 'Essai.', label: 'N', compute } as DataColumn] });

  const ofKind = (op: 'eq' | 'ne', value: string) => [{ field: 'kind', op, value }];
  const ofScope = (value: string) => [{ field: 'journal.scope', op: 'eq' as const, value }];

  it.each([
    ['le modèle de base', entity('ManagementFee', { thirdPartyManagement: true })],
    ['les retenues', entity('RentWithholding')],
    ['le chemin d’agence', entity('JournalEntryLine', { tenantPath: 'entry.tenantId' })],
    ['une jointure', entity('CashVoucher', { columns: [column('journalEntry.reference')] })],
    ['un filtre', entity('CashVoucher', { where: [{ field: 'journalEntry.isLocked', op: 'eq', value: true }] })],
    ['les comptes de tous les tiers', entity('ThirdPartyAccount')],
    ['les comptes de propriétaires', entity('ThirdPartyAccount', { where: ofKind('eq', 'OWNER') })],
    [
      'un filtre qui laisse passer les propriétaires',
      entity('ThirdPartyAccount', { where: [{ field: 'kind', op: 'in', values: ['OWNER', 'SUPPLIER'] }] })
    ],
    ['la comptabilité de l’agence', entity('JournalEntry', { where: ofScope('OPERATIONS') })],
    ['un compte d’enfants', counted('ChartOfAccount', { op: 'countOf', relation: 'journalLines' })],
    [
      'une somme d’enfants',
      counted('TreasuryAccount', { op: 'sumOf', relation: 'chartOfAccount.journalLines', field: 'debit' })
    ],
    [
      'une absence dans un total',
      counted('Contractor', {
        op: 'countOf',
        relation: 'payments',
        where: [{ op: 'notExists', relation: 'journalEntry.voidsEntries' }]
      })
    ],
    [
      'une absence dans une restriction',
      entity('JournalEntry', {
        freshness: undefined,
        rowRestriction: { permission: 'USERS_VIEW', orWhen: [{ op: 'notExists', relation: 'lines' }] }
      })
    ]
  ])('l’exige pour %s', (_case, probe) => {
    expect(problemsOf(probe as DataEntity).join('\n')).toContain(missing);
    expect(problemsOf({ ...(probe as DataEntity), freshness: 'OWNER_ACCOUNTS' }).join('\n')).not.toContain(missing);
  });

  it.each([
    ['le compte d’un fournisseur', entity('Supplier', { columns: [column('thirdPartyAccount.label')] })],
    ['les tiers hors propriétaires', entity('ThirdPartyAccount', { where: ofKind('ne', 'OWNER') })],
    [
      'une liste de tiers sans propriétaire',
      entity('ThirdPartyAccount', { where: [{ field: 'kind', op: 'in', values: ['SUPPLIER', 'EMPLOYEE'] }] })
    ],
    [
      'l’annulation d’un règlement fournisseur',
      {
        ...counted('SupplierInvoice', {
          op: 'countOf',
          relation: 'paymentAllocations',
          where: [{ op: 'notExists', relation: 'payment.journalEntry.voidsEntries' }]
        }),
        permissions: ['FINANCE_ACCOUNTS_READ']
      }
    ]
  ])('en dispense %s, et refuse alors une attente inutile', (_case, probe) => {
    expect(problemsOf(probe as DataEntity)).toEqual([]);
    expect(problemsOf({ ...(probe as DataEntity), freshness: 'OWNER_ACCOUNTS' }).join()).toContain('sans objet');
  });

  it('ne garde l’attente que pour les données de gestion locative et la comptabilité de l’agence', () => {
    expect(dataRegistry.entities.filter(item => item.freshness).map(item => item.name)).toEqual([
      'journal_entries',
      'journal_entry_lines',
      'management_fees',
      'owner_account_movements',
      'owner_accounts',
      'rental_withholdings',
      'treasury_accounts'
    ]);
  });

  it('n’exempte que des relations et des modèles qui existent', () => {
    for (const [model, filter] of Object.entries(FRESHNESS_EXEMPTIONS.rows)) {
      expect(FRESHNESS_MODELS[model]).toBeDefined();
      expect(resolvePath(model, filter.field)).toBeDefined();
    }
    for (const [relation, reason] of Object.entries(FRESHNESS_EXEMPTIONS.relations)) {
      const [model, name] = relation.split('.');
      const field = modelNamed(model).fields.find(candidate => candidate.name === name);
      expect(field && FRESHNESS_MODELS[field.type]).toBeDefined();
      expect(reason.length).toBeGreaterThan(15);
    }
  });

  it('ne la demande pas aux comptes de copropriétaires, ni aux autres vues', () => {
    expect(
      problemsOf(
        entity('OwnerAccount', {
          tenantPath: 'syndicate.tenantId',
          currency: xof,
          columns: [column('balance', 'currency')]
        })
      ).join()
    ).not.toContain('freshness');
    expect(problemsOf(lease())).toEqual([]);
  });
});

describe('valeurs qui ne s’additionnent pas', () => {
  const amount = (model: string, value: object, extra: Partial<DataEntity> = {}) =>
    problemsOf(
      entity(model, {
        permissions: ['FINANCE_ACCOUNTS_READ'],
        currency: { field: 'thirdPartyAccount.currency' },
        columns: [id, { name: 'value', type: 'currency', label: 'Valeur', ...value } as DataColumn],
        ...extra
      })
    ).join();
  const shared = 'peuvent partager Employee.thirdPartyAccount';
  const classed = (view: string, totals: DataTotals) =>
    findEntity(view)
      ?.columns.filter(item => 'totals' in item && item.totals === totals)
      .map(item => item.name);

  it('refuse un solde lu sur un compte que plusieurs lignes peuvent partager', () => {
    const balance = { field: 'thirdPartyAccount.balance' };
    expect(amount('Employee', balance)).toContain(shared);
    expect(amount('Employee', { ...balance, totals: 'NEVER' })).toBe('');
    expect(amount('Employee', { compute: { op: 'greatest', args: [{ literal: 0 }, balance] } })).toContain(shared);
    // Une fiche fournisseur par compte : la contrainte d'unicité est au schéma.
    expect(amount('Supplier', balance)).toBe('');
  });

  it('refuse aussi un total pris sur un parent partagé, et un solde après mouvement', () => {
    const credit = { compute: { op: 'sumOf', relation: 'thirdPartyAccount.movements', field: 'credit' } };
    expect(amount('Employee', credit)).toContain(shared);
    const after = { currency: { field: 'account.currency' } } as const;
    expect(amount('ThirdPartyMovement', { field: 'balanceAfter' }, after)).toContain('solde après mouvement');
    expect(amount('ThirdPartyMovement', { field: 'balanceAfter', totals: 'NEVER' }, after)).not.toContain('totals');
  });

  it('classe chaque colonne dont la somme serait fausse, d’après le code qui l’écrit', () => {
    // Ce que ni le schéma ni le nom ne disent : une colonne qui sort de cette liste redeviendrait additionnable.
    const columns: Readonly<Record<DataTotals, Readonly<Record<string, readonly string[]>>>> = {
      PER_SNAPSHOT: {
        owner_statements: ['total_arrears'],
        asset_valuations: ['estimated_value', 'acquisition_cost'],
        site_progress_entries: ['percent'],
        site_progress_log: ['percent'],
        site_budget_alerts: ['engaged_amount', 'budget_amount'],
        stock_count_values: ['counted_value', 'set_aside_variance_value'],
        stock_count_lines: ['counted_quantity'],
        stock_count_variances: ['expected_quantity', 'counted_quantity', 'variance_quantity'],
        stock_alert_amounts: ['amount'],
        stock_field_capture_quantities: ['proposed_total', 'indicated_quantity']
      },
      AVERAGE_ONLY: {
        cash_sessions: ['opening_float', 'expected_amount', 'counted_amount'],
        cashier_sessions: ['opening_float', 'expected_amount', 'counted_amount'],
        rental_reminders: ['level'],
        rental_penalties: ['days_late', 'rate', 'fixed_amount'],
        // Barèmes, plafonds, seuils et offres concurrentes.
        rental_leases: ['penalty_fixed_amount', 'penalty_cap_amount'],
        rental_penalty_rules: ['fixed_amount', 'cap_amount', 'min_balance_to_apply'],
        rental_management_terms: ['fee_fixed_amount'],
        owner_management_terms: ['fee_fixed_amount'],
        sale_mandates: ['commission_fixed_amount', 'minimum_price'],
        sale_offers: ['amount', 'counter_amount'],
        contacts: ['income_min', 'income_max', 'salary'],
        deals: ['budget_min', 'budget_max'],
        insurance_claims: ['deductible'],
        syndicates: ['total_general_shares'],
        stock_alert_amounts: ['threshold'],
        rental_lease_events: ['previous_rent', 'new_rent', 'previous_charges', 'new_charges', 'revision_rate'],
        syndic_reminders: ['level'],
        syndic_penalties: ['days_late', 'penalty_rate'],
        construction_sites: ['progress_percent'],
        construction_sites_progress_board: ['progress_percent']
      },
      NEVER: {
        stock_field_capture_quantities: ['line_quantity_after'],
        stock_movement_balances: ['quantity_after', 'value_after'],
        stock_movement_levels: ['quantity_after'],
        owner_account_movements: ['balance_after'],
        third_party_movements: ['balance_after'],
        syndic_fund_movements: ['balance_after']
      }
    };
    for (const [totals, views] of Object.entries(columns))
      for (const [view, names] of Object.entries(views))
        expect({ view, totals, marked: classed(view, totals as DataTotals) }).toEqual({
          view,
          totals,
          marked: expect.arrayContaining([...names])
        });
    const photos = dataRegistry.entities.filter(item => item.snapshot).map(item => item.name);
    expect(photos.sort()).toEqual(Object.keys(columns.PER_SNAPSHOT).sort());
  });

  it('dit à l’intérieur de quoi s’additionne une colonne qui mêle des sens, des périodes ou des types', () => {
    const expected: Readonly<Record<string, readonly string[]>> = {
      'rental_leases.rent_amount': ['billing_frequency'],
      'rental_leases.service_charge_amount': ['billing_frequency'],
      'owner_statement_items.amount': ['nature'],
      'third_party_accounts.balance': ['kind'],
      'third_party_movements.debit': ['kind'],
      'rental_deposit_movements.amount': ['movement_type'],
      'syndic_fund_movements.amount': ['direction'],
      'stock_movement_values.total_value': ['movement_type', 'is_decrease'],
      'stock_movements.quantity': ['item_id', 'movement_type', 'is_decrease'],
      'stock_balances.quantity': ['item_id'],
      'syndic_votes.general_shares': ['resolution_id'],
      'syndic_attendances.general_shares': ['meeting_id'],
      'property_expenses.amount': ['recurrence'],
      'properties.price': ['transaction_modes']
    };
    const found = Object.fromEntries(
      Object.keys(expected).map(path => {
        const [view, name] = path.split('.');
        const column = findEntity(view)?.columns.find(item => item.name === name);
        return [path, column && 'within' in column ? column.within : undefined];
      })
    );
    expect(found).toEqual(expected);
  });

  it('refuse un within ou un totalFilters qui cite une colonne absente', () => {
    const problems = checkRegistry(
      {
        ...dataRegistry,
        entities: dataRegistry.entities.map(entity =>
          entity.name === 'third_party_accounts'
            ? {
                ...entity,
                totalFilters: ['absente'],
                columns: entity.columns.map(column =>
                  column.name === 'balance' && column.type === 'currency'
                    ? { ...column, within: ['absente'] as const }
                    : column
                )
              }
            : entity
        )
      },
      context
    );
    expect(problems).toEqual([
      expect.stringContaining('totalFilters : absente'),
      expect.stringContaining('within cite absente')
    ]);
  });

  it('laisse s’additionner la valeur actuelle, le dernier inventaire et les montants d’un budget', () => {
    for (const [view, name] of [
      ['asset_current_values', 'current_value'],
      ['property_current_values', 'current_value'],
      ['stock_location_last_counts', 'last_counted_value'],
      ['owner_accounts', 'last_payout_amount'],
      ['site_budgets', 'initial_total'],
      ['syndic_budgets', 'total_amount']
    ]) {
      const found = findEntity(view)?.columns.find(item => item.name === name);
      expect({ view, totals: found && 'totals' in found ? found.totals : undefined, type: found?.type }).toEqual({
        view,
        totals: undefined,
        type: 'currency'
      });
    }
    // Plusieurs versions : la description dit laquelle compte.
    expect(findEntity('site_budgets')?.description).toContain("SUM(initial_total) avec status = 'VALIDATED'");
    expect(findEntity('syndic_budgets')?.description).toContain('SUM(total_amount) avec status = APPROVED');
  });

  it.each([
    ['share_percent', 'AVERAGE_ONLY'],
    ['days_late', 'AVERAGE_ONLY'],
    ['fiscal_year', 'NEVER'],
    ['sort_order', 'NEVER']
  ] as const)('exige totals sur %s : %s', (name, totals) => {
    const probe = (extra: object) =>
      problemsOf(
        entity('PurchaseOrderLine', {
          tenantPath: 'order.tenantId',
          columns: [{ ...column('quantity', 'number', name), ...extra } as DataColumn]
        })
      ).join();
    expect(probe({})).toContain(`Écrire totals: '${totals}'`);
    expect(probe({ totals })).toBe('');
    // Une moyenne d'années n'a pas plus de sens que leur somme.
    if (totals === 'NEVER') expect(probe({ totals: 'AVERAGE_ONLY' })).toContain("Écrire totals: 'NEVER'");
  });

  it('exige totals sur un prix unitaire, et laisse le montant de la ligne', () => {
    const line = (name: string, field: string) =>
      problemsOf(
        entity('PurchaseOrderLine', {
          tenantPath: 'order.tenantId',
          currency: { field: 'order.currency' },
          columns: [column(field, 'currency', name)]
        })
      ).join();
    expect(line('unit_price', 'unitPrice')).toContain("Écrire totals: 'AVERAGE_ONLY'");
    expect(line('amount', 'amount')).toBe('');
  });

  it('exige d’une photo ce qui l’identifie, prouvé par une contrainte d’unicité', () => {
    const count = (snapshot: DataEntity['snapshot'], totals: DataTotals = 'PER_SNAPSHOT') =>
      problemsOf(
        entity('StockCountLine', {
          tenantPath: 'count.tenantId',
          permissions: ['STOCK_VIEW'],
          snapshot,
          columns: [
            id,
            column('countId', 'string', 'count_id'),
            column('count.countedAt', 'date', 'counted_on'),
            column('countedAtServer', 'datetime', 'counted_at'),
            { ...column('countedQuantity', 'number'), totals } as DataColumn
          ]
        })
      ).join();
    expect(count({ columns: ['count_id'] })).toBe('');
    expect(count({ columns: ['id'] })).toBe('');
    expect(count(undefined)).toContain('sans snapshot');
    expect(count({ columns: ['count_id'] }, 'NEVER')).toContain('snapshot sans aucune colonne');
    // Deux comptages le même jour : la date ne prouve rien.
    expect(count({ columns: ['counted_at'] })).toContain('aucune contrainte d’unicité'.replace('’', "'"));
    expect(count({ columns: ['count_id', 'counted_at'] })).toContain('contrainte');
    expect(count({ columns: ['counted_on'] })).toContain('champs exposés du modèle lui-même');
    expect(count({ columns: ['absente'] })).toContain('champs exposés du modèle lui-même');
    const current = (name: string) => count({ columns: ['count_id'], current: name });
    expect(current('stock_location_last_counts.last_counted_value')).toBe('');
    expect(current('stock_location_last_counts.label')).toContain('pas une colonne numérique');
    expect(current('stock_count_values.counted_value')).toContain('pas une situation actuelle');
  });

  it('marque les soldes partagés du registre, et dit où lire le total', () => {
    const marked = (name: string) =>
      findEntity(name)
        ?.columns.filter(item => 'totals' in item && item.totals === 'NEVER')
        .map(item => item.name);
    const kinds = {
      employees: 'EMPLOYEE',
      land_leases: 'LANDLORD',
      partnership_shares: 'PARTNER',
      contractors: 'CONTRACTOR'
    };
    expect(marked('employees')).toEqual(['balance', 'agency_owes', 'advance_paid']);
    expect(marked('land_leases')).toEqual(['account_balance', 'agency_owes', 'advance_paid']);
    expect(marked('partnership_shares')).toEqual(['account_balance', 'paid_out']);
    expect(marked('contractors')).toEqual(['account_balance']);
    expect(marked('suppliers')).toEqual([]);
    for (const [name, kind] of Object.entries(kinds)) {
      const description = findEntity(name)?.description;
      expect(description).toContain(`SUM(balance) sur third_party_accounts avec kind = '${kind}'`);
    }
  });

  it('ne laisse s’additionner une valeur de parent que sur motif, pour une colonne qui existe', () => {
    for (const [key, reason] of Object.entries(ADDITIVE_PARENT_VALUES)) {
      const [view, name] = key.split('.');
      expect(findEntity(view)?.columns.map(item => item.name)).toContain(name);
      expect(reason.length).toBeGreaterThan(20);
    }
  });
});

describe('dernière ligne liée', () => {
  const latest = (extra: Partial<DataChildLatest> = {}): DataChildLatest => ({
    op: 'latestOf',
    relation: 'counts',
    field: 'countedValue',
    orderBy: ['countedAt', 'createdAt'],
    where: [{ field: 'status', op: 'eq', value: 'VALIDATED' }],
    ...extra
  });
  const location = (compute: DataExpression, type = 'currency', extra: Partial<DataEntity> = {}) =>
    problemsOf(
      entity('StockLocation', {
        feature: 'CONSTRUCTION',
        permissions: ['STOCK_VIEW', 'STOCK_VALUES_VIEW'],
        ...(type === 'currency' ? { currency: { fixed: 'XOF', reason: 'Stock en francs CFA.' } } : {}),
        columns: [id, { name: 'value', type, label: 'Valeur', compute } as DataColumn],
        ...extra
      })
    ).join();

  it('accepte tout type de champ, seul ou en première valeur renseignée', () => {
    expect(location(latest())).toBe('');
    expect(location({ op: 'coalesce', args: [latest(), latest({ field: 'varianceValueNet' })] })).toBe('');
    expect(location(latest({ field: 'countedAt' }), 'date')).toBe('');
    expect(location(latest({ field: 'id' }), 'string')).toBe('');
    expect(location({ op: 'subtract', args: [latest(), latest({ field: 'varianceValueNet' })] })).toBe('');
    expect(location(latest({ where: [...latest().where!, { field: 'countedAt', op: 'beforeNow' }] }))).toBe('');
  });

  it('exige les droits du détail, comme une somme', () => {
    const detail = 'aucune vue de StockCount ouverte';
    // La valeur comptée demande STOCK_VALUES_VIEW ; un brouillon n'est montré par aucune vue de valeurs.
    expect(location(latest(), 'currency', { permissions: ['STOCK_VIEW'] })).toContain('STOCK_VALUES_VIEW');
    expect(location(latest({ where: undefined }))).toContain(detail);
    expect(location(latest(), 'currency', { feature: 'RENTAL' })).toContain(detail);
    // Une valorisation personnelle ne se montre pas à qui ne lit que les biens.
    const property = (where: DataChildLatest['where']) =>
      problemsOf(
        entity('Property', {
          feature: 'PATRIMOINE',
          columns: [
            {
              name: 'valued_on',
              type: 'date',
              label: 'Date',
              compute: { ...latest(), relation: 'assetValuations', field: 'valuatedAt', orderBy: ['valuatedAt'], where }
            }
          ]
        })
      ).join();
    expect(property(undefined)).toContain('AssetValuation exige la restriction de lignes PATRIMOINE_PERSONAL_VIEW');
    expect(property([{ field: 'propertyId', op: 'isNotNull' }])).toBe('');
  });

  it('refuse un ordre incertain, un champ interdit, un type faux et une date sur autre chose', () => {
    expect(location(latest({ orderBy: ['validatedAt'] }))).toContain('ne peut pas ordonner StockCount');
    expect(location(latest({ orderBy: ['location.label'] }))).toContain('ne peut pas ordonner StockCount');
    expect(location(latest({ orderBy: [] as never }))).toContain('attend un ordre');
    expect(location(latest({ orderBy: ['inconnu'] }))).toContain('inconnu');
    expect(location(latest({ field: 'countedAt' }))).toContain('incompatible avec StockCount.countedAt');
    expect(location({ op: 'add', args: [latest({ field: 'countedAt' }), { literal: 1 }] })).toContain(
      'texte et nombres'
    );
    expect(location(latest({ field: 'location.label' }), 'string')).toContain('pas un champ de StockCount');
    expect(location(latest({ where: [{ field: 'status', op: 'beforeNow' }] }))).toContain('pas une date');
    expect(location(latest(), 'number')).toContain('ressemble à un montant');
  });

  it('ne donne la devise de la dernière ligne qu’à des montants de cette ligne', () => {
    const value: DataChildLatest = {
      op: 'latestOf',
      relation: 'assetValuations',
      field: 'estimatedValue',
      orderBy: ['valuatedAt', 'createdAt'],
      where: [{ field: 'propertyId', op: 'isNotNull' }]
    };
    const property = (computes: (DataExpression | string)[], latestCurrency = true) =>
      problemsOf(
        entity('Property', {
          feature: 'PATRIMOINE',
          currency: { field: 'currency', ...(latestCurrency ? { latest: true as const } : {}) },
          columns: computes.map(
            (source, index) =>
              ({
                name: `value_${index}`,
                type: 'currency',
                label: 'Valeur',
                ...(typeof source === 'string' ? { field: source } : { compute: source })
              }) as DataColumn
          )
        })
      ).join();
    const same = 'chaque montant est lu sur la même dernière ligne';
    expect(property([value, { ...value, field: 'acquisitionCost' }])).toBe('');
    expect(property([value], false)).toContain('rien ne prouve que AssetValuation est dans la devise');
    expect(property([value, 'price'])).toContain(same);
    expect(property([value, { ...value, orderBy: ['createdAt'] }])).toContain(same);
    expect(property([{ op: 'add', args: [value, { literal: 1 }] }])).toContain(same);
  });
});

describe('copropriétés en liquidation', () => {
  const refused = 'montre une copropriété en liquidation';
  const active = (field: string) => ({ field, op: 'ne' as const, value: 'IN_LIQUIDATION' });
  const lot = (where: DataEntity['where']) =>
    problemsOf(entity('SyndicateLot', { tenantPath: 'syndicate.tenantId', where })).join();

  it('les écarte de toute vue rattachée à une copropriété, sauf motif écrit', () => {
    expect(lot([])).toContain(`${refused} : filtre { field: 'syndicate.status'`);
    expect(lot([active('syndicate.status')])).toBe('');
    expect(lot([{ field: 'syndicate.status', op: 'in', values: ['ACTIVE', 'IN_DISPUTE'] }])).toBe('');
    expect(lot([{ field: 'syndicate.status', op: 'ne', value: 'IN_DISPUTE' }])).toContain(refused);
    expect(problemsOf(entity('Syndicate')).join()).toContain(refused);
    expect(problemsOf(entity('Syndicate', { where: [active('status')] }))).toEqual([]);
  });

  it('suit une relation facultative vers la copropriété, sauf pour la comptabilité de l’agence', () => {
    const journal = (where: DataEntity['where']) => problemsOf(entity('AccountingJournal', { where })).join();
    expect(journal([])).toContain(refused);
    expect(journal([{ field: 'scope', op: 'eq', value: 'SYNDICATE' }])).toContain(refused);
    expect(journal([{ field: 'scope', op: 'eq', value: 'OPERATIONS' }])).toBe('');
    expect(journal([active('syndicate.status')])).toBe('');
  });

  it('n’exempte que des vues qui existent, avec un motif', () => {
    expect(Object.keys(LIQUIDATION_EXEMPTIONS).sort()).toEqual(['syndic_mandating_agencies', 'syndic_providers']);
    for (const [name, reason] of Object.entries(LIQUIDATION_EXEMPTIONS)) {
      expect(findEntity(name)).toBeDefined();
      expect(reason.length).toBeGreaterThan(20);
    }
  });
});

describe('textes et statuts calculés', () => {
  const values = [
    { code: 'CASH', label: 'Espèces' },
    { code: 'CHECK', label: 'Chèque' }
  ];
  const computed = (model: string, compute: DataExpression, extra: object = {}, own: Partial<DataEntity> = {}) =>
    problemsOf(
      entity(model, {
        tenantPath: agencyFieldOf(modelNamed(model)),
        columns: [{ name: 'v', label: 'V', type: 'string', compute, ...extra } as DataColumn],
        ...own
      })
    ).join('\n');

  it('prend le début d’un texte, en texte ou en énumération', () => {
    const method = { op: 'before', field: 'method', separator: '@' } as const;
    expect(computed('SupplierPayment', method)).toBe('');
    expect(computed('SupplierPayment', method, { type: 'enum', values })).toBe('');
    expect(computed('SupplierPayment', { op: 'concat', args: [method, { field: 'currency' }] })).toBe('');
    expect(computed('SupplierPayment', method, { type: 'number' })).toContain('incompatible');
    expect(computed('SupplierPayment', method, { type: 'enum', values: [] })).toContain('sans valeur');
    for (const separator of ['', '@@', '\\', '\0'])
      expect(computed('SupplierPayment', { ...method, separator })).toContain('un seul caractère');
    expect(computed('SupplierPayment', { ...method, field: 'amount' })).toContain('inutilisable');
    expect(computed('SupplierPayment', { op: 'add', args: [method, { literal: 1 }] }, { type: 'number' })).toContain(
      'mêlant texte et nombres'
    );
  });

  it('ne laisse sortir aucune partie d’un champ interdit', () => {
    for (const [model, field] of [
      ['CrmContact', 'identityDocumentNumber'],
      ['PropertyDocument', 'filePath'],
      ['RentalPenalty', 'override_reason'],
      ['SignatureSigner', 'declineReason'],
      ['Membership', 'user.passwordHash']
    ])
      expect(computed(model, { op: 'before', field, separator: '/' })).toContain('interdit');
    // Un champ soumis à permission le reste.
    expect(computed('Membership', { op: 'before', field: 'user.email', separator: '@' })).toContain('USERS_VIEW');
  });

  it('accepte un code tenu dans un texte libre, avec des libellés complets et distincts', () => {
    const method = (extra: object) =>
      problemsOf(
        entity('SupplierPayment', { columns: [{ ...column('method', 'enum'), values, ...extra } as DataColumn] })
      ).join();
    expect(method({})).toBe('');
    expect(method({ unlisted: 'NULL' })).toBe('');
    expect(method({ values: [] })).toContain('sans valeur');
    expect(method({ values: [...values, values[0]] })).toContain('répétée CASH');
    expect(method({ values: [{ code: 'CASH', label: ' ' }] })).toContain('libellé manquant');
    // La liste d'une vraie énumération reste exigée en entier, même avec `unlisted`.
    expect(
      problemsOf(
        entity('Property', { columns: [{ ...column('status', 'enum'), values, unlisted: 'NULL' } as DataColumn] })
      ).join()
    ).toContain('libellé manquant');
  });

  it('ne nomme qu’un client, sans ouvrir le lien vers sa fiche', () => {
    const own = { permissions: ['RENTAL_LEASES_VIEW'] as [string] };
    expect(computed('RentalLease', { op: 'clientName', client: 'primaryRenter' }, {}, own)).toBe('');
    expect(computed('RentalPayment', { op: 'clientName', client: 'lease.ownerClient' }, {}, own)).toBe('');
    expect(computed('TenantClient', { op: 'clientName' })).toBe('');
    expect(computed('Membership', { op: 'clientName' })).toContain('ne désigne pas un client');
    expect(computed('RentalLease', { op: 'clientName', client: 'createdBy' })).not.toBe('');
    expect(computed('RentalLease', { op: 'clientName', client: 'absente' })).toContain('Champ inconnu');
    expect(computed('RentalLease', { op: 'clientName', client: 'primaryRenter' }, { type: 'number' })).toContain(
      'incompatible'
    );
  });

  describe('premier cas vrai', () => {
    const paid: DataFirstMatch = {
      op: 'firstMatch',
      rules: [
        { when: [{ op: 'gte', left: { field: 'amount_paid' }, right: { field: 'amount_rent' } }], then: 'CHECK' },
        { when: [{ field: 'due_date', op: 'beforeToday' }], then: 'CASH' }
      ]
    };
    const installment = (compute: DataExpression, extra: object = {}) =>
      computed('RentalInstallment', compute, { type: 'enum', values, ...extra });
    const when = (...items: unknown[]) =>
      installment({ op: 'firstMatch', rules: [{ when: items, then: 'CASH' }] } as unknown as DataExpression);

    it('accepte des conditions sur des montants, des dates et des champs', () => {
      expect(installment(paid)).toBe('');
      expect(when({ field: 'status', op: 'eq', value: 'DRAFT' }, { field: 'paid_at', op: 'isNull' })).toBe('');
      expect(when({ field: 'due_date', op: 'beforeNow' })).toBe('');
    });

    it.each([
      ['sans règle', { op: 'firstMatch', rules: [] }, {}, 'sans condition'],
      ['sans condition', { op: 'firstMatch', rules: [{ when: [], then: 'CASH' }] }, {}, 'sans condition'],
      ['avec un code sans libellé', { ...paid, rules: [{ ...paid.rules[0], then: 'AUTRE' }] }, {}, 'sans libellé'],
      ['hors d’une énumération', paid, { type: 'string' }, 'incompatible'],
      ['dans un calcul', { op: 'add', args: [paid, { literal: 1 }] }, { type: 'number' }, "ne s'emploie pas"]
    ])('refuse un statut %s', (_case, compute, extra, message) => {
      expect(installment(compute as DataExpression, extra)).toContain(message);
    });

    it('contrôle chaque champ d’une condition', () => {
      expect(when({ field: 'status', op: 'eq', value: 'X' })).toContain('impossible pour status');
      expect(when({ field: 'status', op: 'beforeToday' })).toContain("n'est pas une date");
      expect(when({ field: 'status', op: 'beforeNow' })).toContain("n'est pas une date");
      expect(when({ op: 'gt', left: { field: 'status' }, right: { literal: 0 } })).toContain('inutilisable');
      expect(when({ field: 'lease.primaryRenter.details', op: 'isNull' })).toContain('interdit');
      expect(when({ op: 'gt', left: { op: 'countOf', relation: 'payments' }, right: { literal: 0 } })).toContain(
        "ni somme ni compte d'enfants"
      );
    });
  });
});

describe('filtre à travers une relation', () => {
  const lots = (where: DataEntity['where']) =>
    problemsOf(entity('SyndicateLot', { tenantPath: 'syndicate.tenantId', where })).join();

  it('accepte une relation, sur une ou plusieurs étapes, et contrôle la valeur et le champ', () => {
    expect(lots([{ field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }])).toBe('');
    expect(
      problemsOf(
        entity('LotTenantAssignment', {
          tenantPath: 'lot.syndicate.tenantId',
          where: [{ field: 'lot.syndicate.status', op: 'notIn', values: ['IN_LIQUIDATION'] }]
        })
      )
    ).toEqual([]);
    expect(lots([{ field: 'syndicate.status', op: 'ne', value: 'LIQUIDEE' }])).toContain('impossible pour status');
    expect(lots([{ field: 'syndicate.logoPath', op: 'isNull' }])).toContain('interdit');
  });
});

describe('relations et liens', () => {
  const relation = {
    name: 'property',
    view: 'properties',
    localColumn: 'property_id',
    remoteColumn: 'id',
    cardinality: 'many-to-one' as const
  };
  const columns = [id, column('property_id', 'string', 'property_id')];

  it('accepte une vue pivot et refuse une vue ou une clé absente, ou non unique', () => {
    expect(problemsOf(lease({ columns, relations: [relation] }))).toEqual([]);
    expect(problemsOf(lease({ columns, relations: [{ ...relation, view: 'absente' }] })).join()).toContain('absente');
    expect(problemsOf(lease({ relations: [relation] })).join()).toContain('clé locale');
    expect(problemsOf(lease({ columns, relations: [{ ...relation, remoteColumn: 'nope' }] })).join()).toContain(
      'clé distante'
    );
    expect(problemsOf(lease({ columns, relations: [{ ...relation, remoteColumn: 'title' }] })).join()).toContain(
      "n'est pas unique"
    );
  });

  it('refuse un lien externe ou une colonne non exposée', () => {
    expect(problemsOf(lease({ recordPath: 'https://exemple.test/{id}' })).join()).toContain('invalide');
    expect(problemsOf(lease({ recordPath: '//exemple.test/{id}' })).join()).toContain('invalide');
    expect(problemsOf(lease({ recordPath: '/rental/leases/{secret}' })).join()).toContain('non exposée');
  });
});

describe('accès', () => {
  const access = (extra: Partial<DataAccess> = {}): DataAccess => ({
    permissions: new Set(['PROPERTIES_VIEW']),
    features: null,
    ownAssetsOnly: false,
    ...extra
  });

  it('n’ouvre que les vues dont l’utilisateur a toutes les permissions et le module', () => {
    const sample = buildRegistry([
      {
        key: 'administration',
        entities: [
          entity('Property', { name: 'biens' }),
          entity('Property', { name: 'biens_et_membres', permissions: ['PROPERTIES_VIEW', 'USERS_VIEW'] }),
          lease({ name: 'baux', permissions: ['RENTAL_LEASES_VIEW'], feature: 'RENTAL' })
        ],
        exclusions: {},
        pending: []
      }
    ]);
    const names = (extra: Partial<DataAccess>) => readableEntities(access(extra), sample).map(item => item.name);
    const all = new Set(['PROPERTIES_VIEW', 'USERS_VIEW', 'RENTAL_LEASES_VIEW']);
    expect(names({})).toEqual(['biens']);
    expect(names({ permissions: all })).toEqual(['baux', 'biens', 'biens_et_membres']);
    expect(names({ permissions: all, features: new Set(['CORE']) })).toEqual(['biens', 'biens_et_membres']);

    // Registre réel : aucune vue ouverte n'exige autre chose que le seul droit détenu.
    const opened = readableEntities(access());
    expect(opened.map(item => item.name)).toContain('properties');
    expect(opened.filter(item => item.permissions.some(permission => permission !== 'PROPERTIES_VIEW'))).toEqual([]);
  });

  it('exige toutes les permissions, le module et la gestion pour un tiers', () => {
    expect(readableEntities(access({ permissions: new Set() }))).toEqual([]);
    expect(readableEntities(access({ features: new Set() }))).toEqual([]);
    const double = entity('Property', { permissions: ['PROPERTIES_VIEW', 'USERS_VIEW'] });
    expect(canReadEntity(double, access())).toBe(false);
    const managed = entity('Property', { thirdPartyManagement: true });
    expect(canReadEntity(managed, access())).toBe(true);
    expect(canReadEntity(managed, access({ ownAssetsOnly: true }))).toBe(false);
  });

  it('retrouve une vue par son nom exact et liste les permissions de lignes', () => {
    expect(findEntity('rental_receipts')?.model).toBe('RentalPayment');
    expect(findEntity('constructor')).toBeUndefined();
    expect(
      rowPermissionKeys(
        buildRegistry([
          {
            key: 'patrimoine',
            entities: [entity('Asset', { rowRestriction: { permission: 'PATRIMOINE_PERSONAL_VIEW' } })],
            exclusions: {},
            pending: []
          }
        ])
      )
    ).toEqual(['PATRIMOINE_PERSONAL_VIEW']);
  });
});

describe('module gestion locative', () => {
  const rental = dataRegistry.modules.find(item => item.key === 'rental')!;

  it('est complet : rien en attente, prélèvements exclus au niveau central', () => {
    expect(rental.pending).toEqual([]);
    expect(Object.keys(rental.exclusions)).toEqual(['LeaseInspectionPhoto']);
    expect(rental.entities.filter(item => item.model.startsWith('DirectDebit'))).toEqual([]);
  });

  it('n’expose aucun identifiant technique, téléphone, preuve ou clé', () => {
    const fields = rental.entities.flatMap(item =>
      item.columns.flatMap(c => ('field' in c && c.field ? [c.field] : []))
    );
    expect(
      fields.filter(field =>
        /idempotency|psp_|proof|phone|file_|_url|checkoutUrl|codePaiement|Token|metadata/i.test(field)
      )
    ).toEqual([]);
  });

  it('réserve les honoraires et les retenues à la gestion pour un tiers', () => {
    expect(
      rental.entities
        .filter(item => item.thirdPartyManagement)
        .map(item => item.name)
        .sort()
    ).toEqual(['rental_management_terms', 'rental_withholdings']);
    expect(findEntity('rental_withholdings')?.permissions).toEqual(['FINANCE_ACCOUNTS_READ']);
  });

  it('garde les paiements de tous statuts à part des encaissements', () => {
    expect(findEntity('rental_payments')?.where).toBeUndefined();
  });
});
