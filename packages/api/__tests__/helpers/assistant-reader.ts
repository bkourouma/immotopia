import { PrismaClient } from '@prisma/client';
import { ASSISTANT_ROLE, generateProvisionSql, generateViewsSql } from '../../src/lib/ai/data-layer/generate-views';
import { dataRegistry } from '../../src/lib/ai/data-layer/registry';

/**
 * Role de lecture de l'assistant, pour les suites sur base reelle. Il est global au serveur : cree s'il
 * manque, jamais supprime, et son mot de passe n'est jamais change.
 */
const READER_PASSWORD = 'assistant-reader-fixture';

/** Decoupe un script SQL en instructions : blocs $$, chaines, identifiants et commentaires compris. */
function splitStatements(script: string): string[] {
  const statements: string[] = [];
  let current = '';
  let index = 0;
  const take = (end: string) => {
    const found = script.indexOf(end, index + end.length);
    const stop = found < 0 ? script.length : found + end.length;
    current += script.slice(index, stop);
    index = stop;
  };
  while (index < script.length) {
    if (script.startsWith('--', index)) {
      const eol = script.indexOf('\n', index);
      index = eol < 0 ? script.length : eol;
    } else if (script.startsWith('$$', index)) take('$$');
    else if (script[index] === "'") take("'");
    else if (script[index] === '"') take('"');
    else if (script[index] === ';') {
      statements.push(current.trim());
      current = '';
      index += 1;
    } else current += script[index++];
  }
  statements.push(current.trim());
  return statements.filter(Boolean);
}

type Admin = Pick<PrismaClient, '$executeRawUnsafe'>;

/** Le role est partage par tout le serveur : deux suites peuvent l'ecrire en meme temps. */
export async function execute(admin: Admin, statement: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await admin.$executeRawUnsafe(statement);
      return;
    } catch (error) {
      if (attempt >= 5 || !String(error).includes('tuple concurrently updated')) throw error;
      await new Promise(resolve => setTimeout(resolve, 100 * attempt));
    }
  }
}

/** Vues du registre et mise en service du role, comme au deploiement. Peut etre rejoue. */
export async function prepareReader(admin: Admin): Promise<void> {
  await execute(
    admin,
    `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ASSISTANT_ROLE}') THEN
      CREATE ROLE ${ASSISTANT_ROLE} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
        PASSWORD '${READER_PASSWORD}';
    END IF;
  EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
  END $$`
  );
  for (const script of [generateViewsSql(dataRegistry), generateProvisionSql(dataRegistry)])
    for (const statement of splitStatements(script)) await execute(admin, statement);
}

export interface Reader {
  client: PrismaClient;
  url: string;
  /**
   * Vrai : connexion d'administration qui endosse le role (`options=-c role=…`), parce que le mot de passe du
   * role partage n'est pas celui de la fixture (poste de developpement). Vues et droits sont alors eprouves,
   * pas `readAssistantSql`, qui exige une vraie connexion du role.
   */
  assumed: boolean;
}

/** En CI le role est neuf : un refus de connexion y est un echec, jamais un repli. */
export async function connectReader(databaseUrl: string): Promise<Reader> {
  const direct = new URL(databaseUrl);
  direct.username = ASSISTANT_ROLE;
  direct.password = READER_PASSWORD;
  direct.searchParams.set('connection_limit', '1');
  const client = new PrismaClient({ datasourceUrl: direct.toString(), log: [] });
  try {
    await client.$queryRaw`SELECT 1`;
    return { client, url: direct.toString(), assumed: false };
  } catch (error) {
    await client.$disconnect();
    if (process.env.CI || !/authentication failed|credentials/i.test(String(error))) throw error;
  }
  const assumed = new URL(databaseUrl);
  assumed.searchParams.set('connection_limit', '1');
  assumed.searchParams.set('options', `-c role=${ASSISTANT_ROLE}`);
  return {
    client: new PrismaClient({ datasourceUrl: assumed.toString(), log: [] }),
    url: assumed.toString(),
    assumed: true
  };
}
