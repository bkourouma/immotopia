import { Request, Response } from 'express';
import {
  asyncHandler,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from '../middleware/error-middleware';
import { t } from '../i18n';
import { parseIntParam } from '../utils/query-params';
import { getUserPermissions } from '../services/permission-service';
import {
  getDefinition,
  getDefinitions,
  buildCatalog,
  viewPermissionOf,
  voidPermissionOf
} from '../services/document-generator/registry';
import { listEntities } from '../services/document-generator/entity-resolvers';
import { prefillFor } from '../services/document-generator/prefill';
import {
  assertCanUseType,
  generateDocumentForType,
  getGeneratedDocumentFile,
  listGeneratedDocuments,
  voidGeneratedDocument
} from '../services/document-generator/generated-document-service';
import type { EntityKind, GeneratorActor } from '../services/document-generator/types';

/**
 * Réponses : `{ success: true, data }`, comme les autres contrôleurs du dépôt. Le tenant et
 * l'utilisateur viennent UNIQUEMENT de `req.tenantContext` / `req.user`, jamais du corps.
 */

const ENTITY_KINDS: readonly EntityKind[] = [
  'property',
  'lease',
  'contact',
  'owner',
  'tenantClient',
  'vendor',
  'syndicate',
  'coOwner',
  'maintenanceTicket',
  'user'
];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FILTER_LENGTH = 200;
const MAX_ID_LENGTH = 100;
const DEFAULT_PAGE_SIZE = 20;

function requireActor(req: Request): GeneratorActor {
  const tenantId = req.tenantContext?.tenantId;
  const userId = req.user?.userId;
  if (!tenantId || !userId) throw new UnauthorizedError(t('Authentification requise.'));
  return { tenantId, userId };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Paramètre de requête texte facultatif : absent ou vide → `undefined`, tableau/objet → 400. */
function optionalText(raw: unknown, name: string): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string' || raw.length > MAX_FILTER_LENGTH) {
    throw new BadRequestError(t('Paramètre invalide : {{name}}.', { name }));
  }
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

function requireTypeKey(raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim() === '' || raw.length > MAX_ID_LENGTH) {
    throw new BadRequestError(t('Type de document invalide.'));
  }
  return raw;
}

function requireDocumentId(raw: unknown): string {
  // Un identifiant mal formé est indiscernable d'un document inexistant (même 404).
  if (typeof raw !== 'string' || !UUID_PATTERN.test(raw)) throw new NotFoundError(t('Document introuvable.'));
  return raw;
}

/**
 * Droit de lecture du module de l'entité, exigé EN PLUS de la permission d'un type de document.
 * Types absents (owner, tenantClient, vendor, maintenanceTicket, user) : pas de permission de
 * lecture évidente, seule la permission propre d'un type de document utilisant l'entité s'applique.
 */
const ENTITY_READ_PERMISSION: Partial<Record<EntityKind, string>> = {
  property: 'PROPERTIES_VIEW',
  lease: 'RENTAL_LEASES_VIEW',
  contact: 'CRM_CONTACTS_VIEW',
  syndicate: 'SYNDIC_VIEW',
  coOwner: 'SYNDIC_VIEW'
};

/**
 * Clés des types dont l'utilisateur détient `requiredPermission` ET le droit de lecture
 * (`viewPermission`, défaut `requiredPermission`) : historique et téléchargement. GENERATE sans
 * VIEW : document absent de la liste et 404 au téléchargement (même réponse qu'un inexistant).
 */
async function viewableTypeKeys(actor: GeneratorActor): Promise<string[]> {
  const permissions = new Set(await getUserPermissions(actor.userId, actor.tenantId));
  return getDefinitions()
    .filter(def => permissions.has(def.requiredPermission) && permissions.has(viewPermissionOf(def)))
    .map(def => def.key);
}

/** Clés des types que l'utilisateur peut annuler : `requiredPermission` ET `voidPermission`. */
async function voidableTypeKeys(actor: GeneratorActor): Promise<string[]> {
  const permissions = new Set(await getUserPermissions(actor.userId, actor.tenantId));
  return getDefinitions()
    .filter(def => permissions.has(def.requiredPermission) && permissions.has(voidPermissionOf(def)))
    .map(def => def.key);
}

export const getCatalogHandler = asyncHandler(async (req: Request, res: Response) => {
  const actor = requireActor(req);
  const permissions = new Set(await getUserPermissions(actor.userId, actor.tenantId));
  res.json({ success: true, data: buildCatalog(getDefinitions(), permission => permissions.has(permission)) });
});

export const listEntitiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const actor = requireActor(req);
  const entity = req.params.entity as EntityKind;
  if (!ENTITY_KINDS.includes(entity)) throw new BadRequestError(t("Type d'entité inconnu."));

  // Règle : un type d'entité ne se liste que si l'utilisateur détient la permission propre
  // d'AU MOINS UN type de document dont une étape `entity` porte ce type d'entité. Sans cela,
  // n'importe quel membre (DOCUMENT_GENERATOR_USE suffit pour entrer) listerait contacts,
  // propriétaires, etc. sans droit sur le module qui les concerne. S'y ajoute, pour les types
  // listés dans ENTITY_READ_PERMISSION, la permission de lecture du module de l'entité.
  const permissions = new Set(await getUserPermissions(actor.userId, actor.tenantId));
  const usable = getDefinitions()
    .filter(def => permissions.has(def.requiredPermission))
    .some(def => def.steps.some(step => step.kind === 'entity' && step.entity === entity));
  // Droit de lecture du module de l'entité : la permission du type de document ne suffit pas.
  const readPermission = ENTITY_READ_PERMISSION[entity];
  if (!usable || (readPermission && !permissions.has(readPermission))) {
    throw new ForbiddenError(t("Vous n'avez pas les droits nécessaires pour effectuer cette action."));
  }

  const items = await listEntities(actor.tenantId, entity, {
    search: optionalText(req.query.search, 'search'),
    propertyId: optionalText(req.query.propertyId, 'propertyId'),
    leaseId: optionalText(req.query.leaseId, 'leaseId'),
    limit: parseIntParam(req.query.limit, 'limit', { min: 1, max: 100 })
  });
  res.json({ success: true, data: items });
});

export const prefillHandler = asyncHandler(async (req: Request, res: Response) => {
  const actor = requireActor(req);
  const body: Record<string, unknown> = isRecord(req.body) ? req.body : {};
  const typeKey = requireTypeKey(body.typeKey);
  const def = getDefinition(typeKey);
  await assertCanUseType(actor, def);

  const rawEntities = body.entities ?? {};
  if (!isRecord(rawEntities)) throw new BadRequestError(t('Les entités choisies sont invalides.'));
  const entities: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawEntities)) {
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || value.length > MAX_ID_LENGTH) {
      throw new BadRequestError(t('Les entités choisies sont invalides.'));
    }
    entities[key] = value;
  }

  res.json({ success: true, data: await prefillFor(actor.tenantId, def, entities, actor) });
});

export const generateHandler = asyncHandler(async (req: Request, res: Response) => {
  const actor = requireActor(req);
  const body: Record<string, unknown> = isRecord(req.body) ? req.body : {};
  const typeKey = requireTypeKey(body.typeKey);

  if (body.title !== undefined && body.title !== null) {
    if (typeof body.title !== 'string') throw new BadRequestError(t('Titre invalide.'));
    if (body.title.trim().length > MAX_FILTER_LENGTH) {
      throw new BadRequestError(t('Le titre ne doit pas dépasser {{max}} caractères.', { max: MAX_FILTER_LENGTH }));
    }
  }

  const rawEntities = body.entities ?? {};
  if (!isRecord(rawEntities)) throw new BadRequestError(t('Les entités choisies sont invalides.'));
  const rawValues = body.values ?? {};
  if (!isRecord(rawValues)) throw new BadRequestError(t('Les valeurs saisies sont invalides.'));

  const result = await generateDocumentForType(actor, {
    typeKey,
    entities: rawEntities as Record<string, string>,
    values: rawValues,
    format: body.format as 'pdf' | 'docx',
    title: typeof body.title === 'string' ? body.title : undefined
  });
  res.status(201).json({ success: true, data: result });
});

export const listHistoryHandler = asyncHandler(async (req: Request, res: Response) => {
  const actor = requireActor(req);
  const page = parseIntParam(req.query.page, 'page', { min: 1, max: 100000 }) ?? 1;
  const pageSize = parseIntParam(req.query.pageSize, 'pageSize', { min: 1, max: 100 }) ?? DEFAULT_PAGE_SIZE;
  const [typeKeys, voidableKeys] = await Promise.all([viewableTypeKeys(actor), voidableTypeKeys(actor)]);

  const data = await listGeneratedDocuments(actor.tenantId, {
    typeKeys,
    voidableTypeKeys: voidableKeys,
    typeKey: optionalText(req.query.typeKey, 'typeKey'),
    propertyId: optionalText(req.query.propertyId, 'propertyId'),
    page,
    pageSize
  });
  res.json({ success: true, data });
});

export const downloadHistoryHandler = asyncHandler(async (req: Request, res: Response) => {
  const actor = requireActor(req);
  const id = requireDocumentId(req.params.id);
  const typeKeys = await viewableTypeKeys(actor);

  const { buffer, mimeType, filename } = await getGeneratedDocumentFile(actor.tenantId, id, typeKeys);
  res.setHeader('Content-Type', mimeType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Content-Length', buffer.length.toString());
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buffer);
});

export const voidHistoryHandler = asyncHandler(async (req: Request, res: Response) => {
  const actor = requireActor(req);
  const id = requireDocumentId(req.params.id);
  const [viewable, voidable] = await Promise.all([viewableTypeKeys(actor), voidableTypeKeys(actor)]);

  const data = await voidGeneratedDocument(actor, id, { viewable, voidable });
  res.json({ success: true, data, message: t('Document annulé.') });
});
