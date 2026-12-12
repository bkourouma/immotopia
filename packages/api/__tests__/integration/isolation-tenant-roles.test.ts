/**
 * Profils d'utilisateurs de l'agence (`/api/tenants/:tenantId/roles`) : un profil personnalise
 * d'une agence est invisible et intouchable depuis une autre agence. Meme style que
 * isolation-syndic-lot.test.ts : base DEDIEE via `npm run test:isolation`
 * (`DATABASE_URL_TEST`), sinon ignore.
 *
 * Pas de scenario de creation reussie : l'option CUSTOM_ROLES depend du mode d'abonnement de
 * l'environnement de test ; le service est couvert par des tests unitaires.
 */

import '../helpers/app-shims';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/database';
import { generateCustomRoleKey } from '../../src/lib/rbac/tenant-roles';
import { createTestTenant, createTenantAdminUser, cleanupTenants, TestTenant, TestUser } from '../helpers/fixtures';

const DATABASE_URL_TEST = process.env.DATABASE_URL_TEST;
const HAS_TEST_DATABASE = Boolean(DATABASE_URL_TEST) && process.env.DATABASE_URL === DATABASE_URL_TEST;
const maybeDescribe = HAS_TEST_DATABASE ? describe : describe.skip;

const PERMISSION_KEYS = ['PROPERTIES_VIEW', 'CRM_CONTACTS_VIEW'];

maybeDescribe("Profils d'utilisateurs : isolation entre agences", () => {
  jest.setTimeout(30000);

  let tenantA: TestTenant;
  let tenantB: TestTenant;
  let adminA: TestUser;
  let roleOfA: string;
  let roleOfB: string;
  let standardRoleId: string;
  const createdTenantIds: string[] = [];
  const createdRoleIds: string[] = [];

  /** Cree directement en base un profil personnalise de l'agence, avec ses permissions. */
  async function createCustomRole(tenantId: string, name: string): Promise<string> {
    const role = await prisma.role.create({
      data: { key: generateCustomRoleKey(), name, scope: 'TENANT', tenantId }
    });
    createdRoleIds.push(role.id);
    for (const key of PERMISSION_KEYS) {
      const permission = await prisma.permission.upsert({
        where: { key },
        update: {},
        create: { key, description: `Permission de test : ${key}` }
      });
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    }
    return role.id;
  }

  beforeAll(async () => {
    tenantA = await createTestTenant('Agence-A-roles');
    tenantB = await createTestTenant('Agence-B-roles');
    createdTenantIds.push(tenantA.id, tenantB.id);
    adminA = await createTenantAdminUser(tenantA, 'admin-a-roles');
    roleOfA = await createCustomRole(tenantA.id, 'Profil A');
    roleOfB = await createCustomRole(tenantB.id, 'Profil B');
    const standard = await prisma.role.findUniqueOrThrow({ where: { key: 'TENANT_ADMIN' }, select: { id: true } });
    standardRoleId = standard.id;
  });

  afterAll(async () => {
    try {
      await prisma.rolePermission.deleteMany({ where: { roleId: { in: createdRoleIds } } });
      await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
      await cleanupTenants(createdTenantIds);
    } finally {
      await prisma.$disconnect();
    }
  });

  const base = () => `/api/tenants/${tenantA.id}/roles`;
  const authed = () => ({ Authorization: adminA.authHeader });

  it("GET /roles : le profil de l'agence et les standards, jamais celui d'une autre agence", async () => {
    const res = await request(app).get(base()).set(authed());
    expect(res.status).toBe(200);
    const ids = JSON.stringify(res.body);
    expect(ids).toContain(roleOfA);
    expect(ids).toContain(standardRoleId);
    expect(ids).not.toContain(roleOfB);
  });

  it("GET /roles/<id d'un profil d'une autre agence> -> 404", async () => {
    const res = await request(app).get(`${base()}/${roleOfB}`).set(authed());
    expect(res.status).toBe(404);
  });

  it("PATCH /roles/<id d'un profil d'une autre agence> -> 404 et le profil reste inchange", async () => {
    const res = await request(app).patch(`${base()}/${roleOfB}`).set(authed()).send({ name: 'Renomme par A' });
    expect(res.status).toBe(404);
    const role = await prisma.role.findUnique({ where: { id: roleOfB }, select: { name: true } });
    expect(role?.name).toBe('Profil B');
  });

  it("DELETE /roles/<id d'un profil d'une autre agence> -> 404 et le profil existe toujours", async () => {
    const res = await request(app).delete(`${base()}/${roleOfB}`).set(authed());
    expect(res.status).toBe(404);
    const role = await prisma.role.findUnique({ where: { id: roleOfB }, select: { id: true } });
    expect(role).not.toBeNull();
  });

  it('PATCH sur un profil standard (TENANT_ADMIN) -> 403', async () => {
    const res = await request(app).patch(`${base()}/${standardRoleId}`).set(authed()).send({ name: 'Piratage' });
    expect(res.status).toBe(403);
    const role = await prisma.role.findUnique({ where: { id: standardRoleId }, select: { name: true } });
    expect(role?.name).not.toBe('Piratage');
  });

  it("POST avec tenantId, key ou scope dans le corps -> 400 (corps strict), rien n'est cree", async () => {
    const before = await prisma.role.count({ where: { tenantId: tenantB.id } });
    const res = await request(app).post(base()).set(authed()).send({
      name: 'Profil intrus',
      permissionKeys: PERMISSION_KEYS,
      tenantId: tenantB.id,
      key: 'TENANT_ADMIN',
      scope: 'PLATFORM'
    });
    expect(res.status).toBe(400);
    expect(await prisma.role.count({ where: { tenantId: tenantB.id } })).toBe(before);
  });

  it("un admin de A qui appelle /api/tenants/<B>/roles -> 403 (refus d'acces a l'agence)", async () => {
    const res = await request(app).get(`/api/tenants/${tenantB.id}/roles`).set(authed());
    expect(res.status).toBe(403);
  });
});
