import { PrismaClient } from '@prisma/client';
import { ASSISTANT_ROLE } from '../../src/lib/ai/data-layer/generate-views';

/**
 * Copie jetable de la base de test, sur le meme serveur : migrations comprises, et rien a nettoyer
 * ligne a ligne ensuite (le journal d'audit, par exemple, refuse toute suppression). PostgreSQL refuse
 * de copier une base ou quelqu'un est connecte : a creer avant d'importer `src/utils/database`. Le lecteur
 * de l'assistant garde sa connexion d'une suite a l'autre du meme processus : seules ses sessions sont fermees.
 */
export async function createScratchDatabase(
  source: string,
  name: string
): Promise<{ url: string; drop(): Promise<void> }> {
  if (!/^[a-z][a-z0-9_]{0,50}$/.test(name)) throw new Error(`Nom de base invalide : ${name}`);
  const original = decodeURIComponent(new URL(source).pathname.slice(1));
  const withDatabase = (database: string) => {
    const url = new URL(source);
    url.pathname = `/${database}`;
    return url.toString();
  };
  const run = async (...statements: string[]) => {
    const admin = new PrismaClient({ datasourceUrl: withDatabase('postgres'), log: [] });
    try {
      for (const statement of statements) await admin.$executeRawUnsafe(statement);
    } finally {
      await admin.$disconnect();
    }
  };
  const drop = `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`;
  const release = `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
    WHERE datname = '${original.replace(/'/g, "''")}' AND usename = '${ASSISTANT_ROLE}'`;
  const copy = `CREATE DATABASE "${name}" TEMPLATE "${original.replace(/"/g, '""')}"`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      await run(drop, release, copy);
      break;
    } catch (error) {
      // Une session qui se ferme reste visible un instant.
      if (attempt >= 5 || !String(error).includes('55006')) throw error;
      await new Promise(resolve => setTimeout(resolve, 200 * attempt));
    }
  }
  return { url: withDatabase(name), drop: () => run(drop) };
}
