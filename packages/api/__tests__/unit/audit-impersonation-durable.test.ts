/**
 * Constat A1-02 : les événements IMPERSONATION_* ne passent plus par la file
 * mémoire « au mieux » (plafond, arrêt brutal) ; écriture directe, file de
 * secours protégée en cas d'échec.
 */
import { AuditActionKey } from '../../src/types/audit-types';

const createMany = jest.fn();
const create = jest.fn();

/**
 * Panne de base à levée synchrone, SANS passer par `createMany` (un `jest.fn`).
 *
 * Tant que la base est en panne, chaque `logAuditEvent` au-delà du seuil tente
 * une vidange qui échoue et remet toute la file en place : pour dépasser le
 * plafond il faut ~10 000 vidanges ratées, chacune recevant la file entière.
 * Un `jest.fn` garde les arguments de chaque appel dans `mock.calls`, soit
 * ~50 millions de références de lignes (≈ 400 Mo) par cas, plus 10 000 `Error`.
 * Dans un worker dont le tas porte déjà ts-jest, cela menait le ramasse-miettes
 * près de la limite et le cas (f) au-delà du délai de 10 s en CI. La panne est
 * donc simulée ici, sans rien enregistrer ; `createMany` ne voit que les
 * écritures faites base revenue, celles que les cas vérifient.
 */
let databaseDown = false;
const databaseDownError = new Error('base indisponible');

jest.mock('../../src/utils/database', () => ({
  prisma: {
    auditLog: {
      createMany: (...args: unknown[]) => {
        if (databaseDown) throw databaseDownError;
        return createMany(...args);
      },
      create: (...args: unknown[]) => create(...args)
    }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

import { AUDIT_QUEUE_MAX, flushAuditEvents, logAuditEvent } from '../../src/services/audit-service';

const ordinary = { actionKey: AuditActionKey.PROPERTY_CREATED, entityType: 'PROPERTY', entityId: 'p1' };
const imp = (actionKey: AuditActionKey, entityId = 'i1') => ({ actionKey, entityType: 'IMPERSONATION', entityId });
const tick = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  databaseDown = false;
  createMany.mockReset();
  create.mockReset();
  createMany.mockResolvedValue({ count: 0 });
  create.mockResolvedValue({});
});

afterEach(async () => {
  // Base rétablie même si le cas a échoué en pleine panne : la file doit se vider.
  databaseDown = false;
  createMany.mockResolvedValue({ count: 0 });
  create.mockResolvedValue({});
  await flushAuditEvents();
});

describe('IMPERSONATION_* : écriture durable', () => {
  it('(a) écrit la ligne même quand la file ordinaire a débordé', async () => {
    createMany.mockRejectedValue(new Error('base indisponible'));
    for (let i = 0; i < AUDIT_QUEUE_MAX + 50; i++) logAuditEvent({ ...ordinary, entityId: String(i) });

    logAuditEvent(imp(AuditActionKey.IMPERSONATION_REQUEST, 'req-1'));
    await tick();

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({ actionKey: 'IMPERSONATION_REQUEST', entityId: 'req-1' });
    // Jamais passée par createMany.
    const queued = createMany.mock.calls.flatMap(c => c[0].data as Array<{ actionKey: string }>);
    expect(queued.some(r => r.actionKey === 'IMPERSONATION_REQUEST')).toBe(false);
  });

  it('(b) écrit IMPERSONATION_ENDED directement, sans attendre le flush périodique', async () => {
    logAuditEvent(imp(AuditActionKey.IMPERSONATION_ENDED));
    await tick();
    expect(create).toHaveBeenCalledTimes(1);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('(c) échec de l’écriture directe : la ligne reste en file de secours et survit au plafond', async () => {
    create.mockRejectedValueOnce(new Error('base indisponible'));
    // Levée synchrone : la remise en file et le plafonnement se font pendant la boucle ci-dessous.
    databaseDown = true;
    logAuditEvent(imp(AuditActionKey.IMPERSONATION_DENIED, 'denied-1'));
    await tick();

    for (let i = 0; i < AUDIT_QUEUE_MAX + 50; i++) logAuditEvent({ ...ordinary, entityId: String(i) });
    await tick();

    // La base revient : la ligne protégée est bien écrite par la vidange.
    databaseDown = false;
    createMany.mockResolvedValue({ count: 1 });
    await flushAuditEvents();
    const written = createMany.mock.calls.flatMap(c => c[0].data as Array<{ actionKey: string; entityId: string }>);
    expect(written.some(r => r.actionKey === 'IMPERSONATION_DENIED' && r.entityId === 'denied-1')).toBe(true);
  });

  it('(e) R5 : la ligne rejouée par la file porte le même identifiant que l’écriture directe', async () => {
    // L'écriture directe est validée en base mais remonte une erreur (connexion coupée après coup).
    create.mockRejectedValueOnce(new Error('connexion coupée après validation'));
    logAuditEvent(imp(AuditActionKey.IMPERSONATION_STARTED, 'start-1'));
    await tick();

    const directId = create.mock.calls[0][0].data.id;
    expect(typeof directId).toBe('string');
    expect(directId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

    await flushAuditEvents();
    const call = createMany.mock.calls.find(c =>
      (c[0].data as Array<{ entityId: string }>).some(r => r.entityId === 'start-1')
    )!;
    const replayed = (call[0].data as Array<{ entityId: string; id?: string }>).find(r => r.entityId === 'start-1')!;
    expect(replayed.id).toBe(directId);
    // Le rejeu est absorbé par la clé primaire.
    expect(call[0].skipDuplicates).toBe(true);
  });

  it('(f) N4 : le plafond garde les lignes IMPERSONATION_* et jette les plus anciennes ordinaires', async () => {
    databaseDown = true;
    create.mockRejectedValueOnce(new Error('base indisponible'));
    logAuditEvent(imp(AuditActionKey.IMPERSONATION_DENIED, 'keep-me'));
    await tick();
    for (let i = 0; i < AUDIT_QUEUE_MAX + 5; i++) logAuditEvent({ ...ordinary, entityId: `o-${i}` });
    await tick();

    databaseDown = false;
    createMany.mockResolvedValue({ count: 1 });
    await flushAuditEvents();
    const written = createMany.mock.calls.flatMap(c => c[0].data as Array<{ actionKey: string; entityId: string }>);
    expect(written).toHaveLength(AUDIT_QUEUE_MAX);
    expect(written.some(r => r.entityId === 'keep-me')).toBe(true);
    // Les plus anciennes ordinaires sont parties, les plus récentes restent.
    expect(written.some(r => r.entityId === 'o-0')).toBe(false);
    expect(written.some(r => r.entityId === `o-${AUDIT_QUEUE_MAX + 4}`)).toBe(true);
  });

  it('(d) un événement ordinaire passe toujours par la file', async () => {
    logAuditEvent(ordinary);
    expect(create).not.toHaveBeenCalled();
    await flushAuditEvents();
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
  });
});
