import { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../../config/env';
import { t } from '../../i18n';
import { AppError } from '../../middleware/error-middleware';
import { logger } from '../../utils/logger';
import { dataRegistry, rowPermissionKeys } from './data-layer/registry';

let reader: PrismaClient | undefined;

/** Les seules relations que le rôle peut lire : les vues du registre, dans `assistant_read`. */
const allowedViews = dataRegistry.entities.map(entity => entity.name);
const rowPermissions = new Set(rowPermissionKeys());

/**
 * Droits de l'utilisateur sur les lignes réservées (`rowRestriction`). Sans eux,
 * ces lignes restent invisibles.
 */
export interface AssistantRowAccess {
  userId?: string;
  permissions?: Iterable<string>;
}

function unavailable() {
  return new AppError(t('La lecture SQL de l’assistant est indisponible.'), 503);
}

/**
 * La base n'a pas pu être préparée (contrôle du rôle trop lent, connexion…) : la requête de l'utilisateur n'est
 * jamais partie. L'appelant ne doit pas la lui reprocher ; il reconnaît l'erreur à son `name`.
 */
export class AssistantReaderNotReadyError extends AppError {
  constructor() {
    super(t('La lecture des données est momentanément indisponible. Réessayez dans un instant.'), 503);
    this.name = 'AssistantReaderNotReadyError';
  }
}

const MAX_WAIT_MS = 1_000;
/** Couvre le contrôle du rôle (3 s) puis la requête (2 s). */
const TRANSACTION_TIMEOUT_MS = 6_000;
/** En dessous, une nouvelle tentative n'a pas le temps d'aboutir. */
const MIN_RETRY_TIMEOUT_MS = 2_500;
/** Serveur injoignable ou connexion fermée (P10xx), réserve ou ouverture de transaction trop lente (P20xx). */
const CONNECTION_ERROR_CODES = new Set(['P1001', 'P1002', 'P1017', 'P2024', 'P2028']);

/**
 * Une seule nouvelle tentative, et seulement si le corps de la transaction n'a
 * jamais commencé sur un échec de connexion (première lecture à froid). Les deux
 * tentatives tiennent ensemble dans `MAX_WAIT_MS + TRANSACTION_TIMEOUT_MS`.
 */
async function openTransaction<T>(
  client: PrismaClient,
  body: (tx: Prisma.TransactionClient) => Promise<T>,
  signal: AbortSignal
): Promise<T> {
  let started = false;
  const attempt = (timeout: number) =>
    client.$transaction(
      tx => {
        started = true;
        return body(tx);
      },
      { maxWait: MAX_WAIT_MS, timeout }
    );
  const begin = Date.now();
  try {
    return await attempt(TRANSACTION_TIMEOUT_MS);
  } catch (error) {
    const { code, errorCode } = (error ?? {}) as { code?: string; errorCode?: string };
    // Temps restant, attente d'ouverture de la nouvelle tentative déduite.
    const timeout = TRANSACTION_TIMEOUT_MS - (Date.now() - begin);
    if (started || signal.aborted || !CONNECTION_ERROR_CODES.has(code ?? errorCode ?? '')) throw error;
    if (timeout < MIN_RETRY_TIMEOUT_MS) throw error;
    return attempt(timeout);
  }
}

export async function readAssistantSql(
  tenantId: string,
  sql: Prisma.Sql,
  signal: AbortSignal,
  access: AssistantRowAccess = {}
) {
  const url = env.AI_ASSISTANT_SQL_URL;
  if (!url || !tenantId?.trim()) throw unavailable();
  signal.throwIfAborted();
  reader ??= new PrismaClient({ datasourceUrl: url, log: [] });
  // Vrai seulement quand la requête de l'utilisateur est envoyée : avant, l'échec n'est pas le sien.
  let queried = false;
  let unsafe = false;
  try {
    return await openTransaction(
      reader,
      async tx => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        // Le contrôle du rôle a son propre délai : à froid (connexion neuve), il lit tout le catalogue et peut
        // dépasser la seconde. Il est rejoué à CHAQUE lecture : un droit accordé après coup à ce rôle ferme la
        // lecture suivante. Aucun résultat n'est gardé en mémoire.
        await tx.$executeRaw`SET LOCAL statement_timeout = '3s'`;
        // Compiler une vue à totaux peut prendre plus que ce délai, pour un gain nul.
        await tx.$executeRaw`SET LOCAL jit = off`;
        await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
        await tx.$executeRaw`SET LOCAL search_path = pg_catalog`;
        const [role] = await tx.$queryRaw<{ safe: boolean }[]>`
        SELECT (
          rolname = 'immotopia_assistant_reader'
          AND session_user = current_user
          AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit OR rolreplication)
          AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)
          AND NOT has_database_privilege(current_database(), 'TEMPORARY')
          AND NOT EXISTS (
            SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND left(n.nspname, 3) <> 'pg_'
              AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND (
                has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
                OR has_any_column_privilege(c.oid, 'INSERT, UPDATE, REFERENCES')
                OR (
                  NOT (n.nspname = 'assistant_read' AND c.relname = ANY (${allowedViews}::text[]) AND c.relkind = 'v')
                  AND has_any_column_privilege(c.oid, 'SELECT')
                )
              )
          )
        ) AS safe FROM pg_roles r WHERE rolname = current_user
      `;
        if (!role?.safe) {
          unsafe = true;
          throw unavailable();
        }
        signal.throwIfAborted();
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        // Les trois variables sont toujours posées, même vides : rien ne reste d'une lecture précédente.
        const granted = [...(access.permissions ?? [])].filter(permission => rowPermissions.has(permission)).join(',');
        await tx.$queryRaw`
          SELECT set_config('immotopia.assistant_tenant', ${tenantId}, true),
                 set_config('immotopia.assistant_user', ${access.userId?.trim() ?? ''}, true),
                 set_config('immotopia.assistant_row_permissions', ${granted}, true)
        `;
        queried = true;
        const rows = await tx.$queryRaw<Record<string, unknown>[]>(sql);
        signal.throwIfAborted();
        return rows;
      },
      signal
    );
  } catch (error) {
    // Abandon : sa raison remonte, pas l'erreur Prisma qu'il a pu provoquer.
    signal.throwIfAborted();
    // Ne jamais journaliser l'URL, la requête ni les valeurs métier.
    logger.warn('ImmoCopilot : lecture SQL impossible', {
      errorName: error instanceof Error ? error.name : typeof error,
      stage: queried ? 'query' : 'setup'
    });
    // Rôle refusé : réglage à corriger, pas une panne passagère.
    throw queried || unsafe ? unavailable() : new AssistantReaderNotReadyError();
  }
}
