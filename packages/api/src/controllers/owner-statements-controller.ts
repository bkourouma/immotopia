import { Request, Response } from 'express';
import {
  generateStatementSchema,
  listOwnerStatementsQuerySchema,
  updateStatementSchema
} from '../lib/patrimoine/schemas';
import { t } from '../i18n';
import {
  generateOwnerStatement,
  getOwnerStatementById,
  listOwnerStatements,
  recomputeOwnerStatement,
  updateOwnerStatement
} from '../lib/patrimoine/queries';
import { asyncHandler, BadRequestError, ConflictError } from '../middleware/error-middleware';
import { sendOwnerStatement } from '../lib/patrimoine/notifications';
import { OWNER_STATEMENT_COMPUTATION_VERSION } from '../lib/patrimoine/owner-statement-computation';
import { listOwnerStatementEligibleProperties } from '../lib/patrimoine/owner-statement-eligible-properties';
import { z } from 'zod';
import { visibleIssues } from '../lib/zod-compat';

function resolveTenantId(req: Request): string {
  const tenantId = req.params.tenantId || req.tenantContext?.tenantId;
  if (!tenantId) throw new BadRequestError('TenantId manquant');
  return tenantId;
}

/** Valide les parametres de requete ; toute valeur invalide leve une `BadRequestError` (400). */
export function parseListOwnerStatementsQuery(query: Request['query']) {
  const parsed = listOwnerStatementsQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw new BadRequestError(
      t('Paramètres de recherche invalides.'),
      visibleIssues(parsed.error.issues).map(issue => ({ field: issue.path.join('.'), message: issue.message }))
    );
  }
  return parsed.data;
}

/**
 * GET /tenants/:tenantId/owner-statements
 * Toujours pagine (page 1 de 50 par defaut, limit <= 200) :
 * `{ data, pagination, legacyUnpaidCount }`. Proprietaire limite a ses champs d'affichage.
 */
export const listOwnerStatementsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = resolveTenantId(req);
  const parsedFilters = parseListOwnerStatementsQuery(req.query);
  // Jamais de liste non bornee : sans page ni limit, premiere page de 50.
  const filters =
    parsedFilters.page === undefined && parsedFilters.limit === undefined
      ? { ...parsedFilters, page: 1, limit: 50 }
      : parsedFilters;
  const result = await listOwnerStatements(tenantId, filters);
  if (Array.isArray(result)) {
    res.json({ success: true, data: result });
    return;
  }
  res.json({
    success: true,
    data: result.items,
    pagination: result.pagination,
    legacyUnpaidCount: result.legacyUnpaidCount
  });
});

/** GET /owner-statements/eligible-properties — sélection limitée au propriétaire choisi. */
export const listOwnerStatementEligiblePropertiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = resolveTenantId(req);
  const { ownerContactId } = z.object({ ownerContactId: z.string().guid() }).parse(req.query);
  const data = await listOwnerStatementEligibleProperties(tenantId, ownerContactId);
  res.json({ success: true, data });
});

export const createOwnerStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = resolveTenantId(req);
  const parsed = generateStatementSchema.parse(req.body);
  const data = await generateOwnerStatement(tenantId, parsed);
  res.status(201).json({ success: true, data });
});

export const getOwnerStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = resolveTenantId(req);
  const statementId = req.params.statementId;
  if (!statementId) throw new BadRequestError('StatementId manquant');
  const data = await getOwnerStatementById(tenantId, statementId);
  res.json({ success: true, data });
});

export const updateOwnerStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = resolveTenantId(req);
  const statementId = req.params.statementId;
  if (!statementId) throw new BadRequestError('StatementId manquant');
  const parsed = updateStatementSchema.parse(req.body);
  if (parsed.status === 'SENT') {
    // Marquer « Envoyé » à la main est licite (remise en main propre), mais pas pour un
    // relevé de l'ancien calcul : même garde que l'envoi, il porte un loyer erroné.
    const current = await getOwnerStatementById(tenantId, statementId);
    if (current.computationVersion < OWNER_STATEMENT_COMPUTATION_VERSION) {
      throw new ConflictError(
        t("Ce relevé a été calculé selon l'ancienne méthode : recalculez-le avant de l'envoyer.")
      );
    }
  }
  const data = await updateOwnerStatement(tenantId, statementId, parsed);
  res.json({ success: true, data });
});

export const sendOwnerStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = resolveTenantId(req);
  const statementId = req.params.statementId;
  if (!statementId) throw new BadRequestError('StatementId manquant');

  const statement = await getOwnerStatementById(tenantId, statementId);
  // Un releve de l'ancien calcul porte le loyer du contrat pour un loyer
  // encaisse : l'envoyer tel quel repeterait l'erreur.
  if (statement.computationVersion < OWNER_STATEMENT_COMPUTATION_VERSION) {
    throw new ConflictError("Ce relevé a été calculé selon l'ancienne méthode : recalculez-le avant de l'envoyer.");
  }
  const result = await sendOwnerStatement(statement.id, tenantId);
  res.status(result.sent ? 202 : 200).json({ success: true, data: result });
});

/**
 * Recalcule un relevé avec ses propres biens et son propre mois — le moyen de
 * corriger un relevé produit par l'ancien calcul.
 */
export const recomputeOwnerStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = resolveTenantId(req);
  const statementId = req.params.statementId;
  if (!statementId) throw new BadRequestError('StatementId manquant');
  const data = await recomputeOwnerStatement(tenantId, statementId);
  res.json({ success: true, data });
});
