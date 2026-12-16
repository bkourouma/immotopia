/**
 * Recette CRM, lot 1b :
 *  1. relance / marquage « fait » d'une activité d'une autre agence ou inexistante : 404 typé (jamais 500) ;
 *     idem pour l'affaire d'une autre agence côté rapprochement de biens ;
 *  2. corps invalide de PATCH …/next-action : 422 au format standard, en français ;
 *  3. export CSV : libellés français (comme l'écran) ;
 *  4. export CSV : neutralisation des formules et échappement RFC 4180 ;
 *  5. recherche avancée : page/limit bornés, filtres invalides listés champ par champ, plafond d'export.
 */
const mockPrisma = {
  crmActivity: { findFirst: jest.fn(), update: jest.fn() },
  crmDeal: { findFirst: jest.fn() },
  crmContact: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/middleware/tenant-isolation-middleware', () => ({
  getTenantIdFromRequest: () => 'tenant-A'
}));

import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { errorHandler } from '../../src/middleware/error-middleware';
import { rescheduleFollowUpHandler, markFollowUpDoneHandler } from '../../src/controllers/crm-calendar-controller';
import { getMatchesHandler, matchPropertiesHandler } from '../../src/controllers/crm-matching-controller';
import { advancedSearchHandler, exportSearchHandler } from '../../src/controllers/contact-search-controller';
import { EXPORT_MAX_ROWS, SEARCH_MAX_LIMIT, exportSearchResultsCsv } from '../../src/services/contact-search.service';

const app = express();
app.use(express.json());
app.use((req: Request, _res: Response, next: NextFunction) => {
  (req as any).user = { userId: 'user-1' };
  next();
});
app.patch('/activities/:id/next-action', rescheduleFollowUpHandler);
app.patch('/activities/:id/mark-done', markFollowUpDoneHandler);
app.get('/deals/:dealId/matches', getMatchesHandler);
app.post('/deals/:dealId/match', matchPropertiesHandler);
app.post('/search', advancedSearchHandler);
app.post('/export', exportSearchHandler);
app.use(errorHandler);

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.crmActivity.findFirst.mockResolvedValue(null);
  mockPrisma.crmDeal.findFirst.mockResolvedValue(null);
  mockPrisma.crmContact.findMany.mockResolvedValue([]);
  mockPrisma.crmContact.count.mockResolvedValue(0);
});

describe('1. activité ou affaire d’une autre agence : 404 typé', () => {
  it.each(['mark-done', 'next-action'])('%s : activité introuvable → 404, cherchée avec le tenantId', async route => {
    const res = await request(app)
      .patch(`/activities/other-tenant-id/${route}`)
      .send({ nextActionAt: '2026-12-31T10:00:00Z' });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Activité introuvable');
    expect(res.body.message).not.toMatch(/Failed/);
    expect(mockPrisma.crmActivity.findFirst).toHaveBeenCalledWith({
      where: { id: 'other-tenant-id', tenantId: 'tenant-A' }
    });
    expect(mockPrisma.crmActivity.update).not.toHaveBeenCalled();
  });

  it('identifiant non UUID : même 404 qu’un identifiant inexistant', async () => {
    const res = await request(app).patch('/activities/pas-un-uuid/mark-done');
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Activité introuvable');
  });

  it('affaire d’une autre agence : 404 « Affaire introuvable » sur matches et match', async () => {
    const matches = await request(app).get('/deals/deal-B/matches');
    const match = await request(app).post('/deals/deal-B/match').send({});
    for (const res of [matches, match]) {
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Affaire introuvable');
    }
    expect(mockPrisma.crmDeal.findFirst).toHaveBeenCalledWith({ where: { id: 'deal-B', tenantId: 'tenant-A' } });
  });
});

describe('2. PATCH next-action : validation au format standard', () => {
  it.each([
    [{}, 'La date de prochaine action est obligatoire'],
    [{ nextActionAt: 'garbage' }, 'Date invalide'],
    [{ nextActionAt: { a: 1 } }, 'Date invalide']
  ])('corps %j → 422 VALIDATION_ERROR', async (body, message) => {
    const res = await request(app).patch('/activities/a1/next-action').send(body);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors).toEqual([{ field: 'nextActionAt', message }]);
    expect(JSON.stringify(res.body)).not.toContain('Invalid request data');
    expect(mockPrisma.crmActivity.findFirst).not.toHaveBeenCalled();
  });

  it('date valide : le service est appelé avec la date', async () => {
    await request(app).patch('/activities/a1/next-action').send({ nextActionAt: '2026-12-31T10:00:00Z' });
    expect(mockPrisma.crmActivity.findFirst).toHaveBeenCalledTimes(1);
  });
});

const baseContact = {
  id: 'c1',
  firstName: 'Awa',
  lastName: 'Koné',
  email: 'awa@example.ci',
  phonePrimary: null,
  whatsappNumber: null,
  contactType: 'PERSON',
  status: 'LEAD',
  maturityLevel: 'COLD',
  score: 10,
  assignedTo: null,
  commune: { id: 'k', name: 'Cocody' },
  tags: [{ tag: { id: 't', name: 'VIP', color: null } }],
  deals: [],
  roles: [
    { role: 'PROPRIETAIRE', active: true },
    { role: 'LOCATAIRE', active: false }
  ],
  lastInteractionAt: null,
  nextActionAt: null
};

describe('3 et 4. export CSV', () => {
  it('libellés français (type, statut, maturité, rôles), BOM conservé', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([
      baseContact,
      { ...baseContact, id: 'c2', contactType: 'COMPANY', status: 'ACTIVE_CLIENT', maturityLevel: 'HOT' },
      { ...baseContact, id: 'c3', status: 'ARCHIVED', maturityLevel: 'WARM' }
    ]);
    const csv = await exportSearchResultsCsv('tenant-A', {});
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe(
      'ID,Prénom,Nom,Email,Téléphone,WhatsApp,Type,Statut,Maturité,Score,Commune,Tags,Deals actifs,Rôles'
    );
    expect(lines[1]).toBe('c1,Awa,Koné,awa@example.ci,,,Personne,Prospect,Froid,10,Cocody,VIP,0,Propriétaire');
    expect(lines[2]).toContain(',Société,Client actif,Chaud,');
    expect(lines[3]).toContain(',Personne,Archivé,Tiède,');
    for (const code of ['PERSON', 'COMPANY', 'LEAD', 'ACTIVE_CLIENT', 'COLD', 'HOT', 'PROPRIETAIRE']) {
      expect(csv).not.toContain(code);
    }
  });

  it('une cellule commençant par = + - @ est neutralisée (apostrophe), guillemets et virgules échappés', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([
      {
        ...baseContact,
        firstName: '=HYPERLINK("http://evil")',
        lastName: '+SUM(1)',
        email: 'inj.recette@example.ci',
        phonePrimary: '@cmd',
        whatsappNumber: '-2+3',
        commune: { id: 'k', name: 'Plateau, Abidjan' },
        tags: [{ tag: { id: 't', name: 'ligne1\nligne2', color: null } }]
      }
    ]);
    const csv = await exportSearchResultsCsv('tenant-A', {});
    const body = csv.slice(1);
    expect(body).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(body).toContain(`'+SUM(1)`);
    expect(body).toContain(`'@cmd`);
    expect(body).toContain(`'-2+3`);
    expect(body).toContain('"Plateau, Abidjan"');
    expect(body).toContain('"ligne1\nligne2"');
    // aucune cellule ne commence par un caractère de formule
    expect(body).not.toMatch(/(^|,)"?[=+@]/m);
  });

  it('un numéro de téléphone ou un nombre négatif n’est pas préfixé d’une apostrophe', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([
      { ...baseContact, phonePrimary: '+225 07 00 00 00 00', whatsappNumber: '-1500' }
    ]);
    const csv = await exportSearchResultsCsv('tenant-A', {});
    expect(csv).toContain('+225 07 00 00 00 00');
    expect(csv).not.toContain("'+225");
    expect(csv).toContain(',-1500,');
  });

  it('l’export lit jusqu’à EXPORT_MAX_ROWS lignes (et non le plafond d’une page)', async () => {
    await exportSearchResultsCsv('tenant-A', { limit: 5 });
    expect(mockPrisma.crmContact.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: EXPORT_MAX_ROWS, skip: 0 })
    );
    expect(EXPORT_MAX_ROWS).toBe(10000);
  });

  it('POST /export : en-têtes CSV et filtre toujours borné au tenant', async () => {
    const res = await request(app)
      .post('/export')
      .send({ filters: { statuses: ['LEAD'] } });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const where = mockPrisma.crmContact.findMany.mock.calls[0][0].where;
    expect(where.AND[0]).toEqual({ tenantId: 'tenant-A' });
  });
});

describe('5. recherche avancée : bornes et validation', () => {
  it('page 99999 et limit 100000 : bornés, jamais de 500', async () => {
    const res = await request(app)
      .post('/search')
      .send({ filters: { page: 99999, limit: 100000 } });
    expect(res.status).toBe(200);
    const call = mockPrisma.crmContact.findMany.mock.calls[0][0];
    expect(call.take).toBe(SEARCH_MAX_LIMIT);
    expect(res.body.pagination.limit).toBe(SEARCH_MAX_LIMIT);
    expect(res.body.pagination.page).toBe(99999);
  });

  it('page 0, limit négative ou texte : valeurs par défaut', async () => {
    const res = await request(app)
      .post('/search')
      .send({ filters: { page: -3, limit: 'abc' } });
    expect(res.status).toBe(200);
    expect(res.body.pagination).toMatchObject({ page: 1, limit: 50 });
    const res2 = await request(app)
      .post('/search')
      .send({ filters: { page: 1e15, limit: 0 } });
    expect(res2.status).toBe(200);
    expect(res2.body.pagination.page).toBeLessThanOrEqual(100000);
    expect(res2.body.pagination.limit).toBe(1);
  });

  it('filtres invalides : 422 VALIDATION_ERROR avec les champs fautifs en français', async () => {
    const res = await request(app)
      .post('/search')
      .send({ filters: { statuses: ['BIDON'], scoreMin: 'beaucoup', createdAfter: 'garbage', hasNextAction: 'oui' } });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    const fields = res.body.errors.map((e: { field: string }) => e.field).sort();
    expect(fields).toEqual(['createdAfter', 'hasNextAction', 'scoreMin', 'statuses.0']);
    const byField = Object.fromEntries(res.body.errors.map((e: any) => [e.field, e.message]));
    expect(byField.createdAfter).toBe('Date invalide');
    expect(byField.scoreMin).toBe('Nombre attendu');
    expect(byField['statuses.0']).toBe('Valeur non autorisée');
    expect(mockPrisma.crmContact.findMany).not.toHaveBeenCalled();
  });

  it('l’export refuse aussi des filtres invalides', async () => {
    const res = await request(app)
      .post('/export')
      .send({ filters: { maturityLevels: 'HOT' } });
    expect(res.status).toBe(422);
    expect(res.body.errors[0].field).toBe('maturityLevels');
  });
});
