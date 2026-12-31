import { EVAL_MODULES, type EvalModule } from './types';

/** Arguments du lanceur du banc (`scripts/ai-eval.ts`). Fonctions pures. */

export interface EvalOptions {
  tenantId: string;
  userId: string;
  modules: EvalModule[];
  ids: string[];
  limit?: number;
  /** `undefined` : dossier par défaut `packages/api/coverage/ai-eval/`, ignoré par git. */
  outDir?: string;
  real: boolean;
  oraclesOnly: boolean;
}

export type ParsedEvalArgs = { help: true } | { help: false; options: EvalOptions };

export const EVAL_HELP = `Banc d'évaluation de l'assistant ImmoCopilot.

Usage : npm run ai:eval -- --tenant <id> --user <id> [options]

  --tenant <id>      agence évaluée (obligatoire)
  --user <id>        membre actif de cette agence (obligatoire)
  --module <module>  ne jouer que ce module (répétable)
  --id <id>          ne jouer que cette question (répétable)
  --limit <n>        jouer au plus n questions
  --sortie <dossier> dossier du rapport (défaut : packages/api/coverage/ai-eval/)
  --reel             appeler le fournisseur configuré : appels PAYANTS
                     (sans cette option : faux fournisseur, aucun appel externe)
  --oracles-seuls    calculer seulement les valeurs attendues, aucun appel au modèle
  --help, -h         afficher cette aide

Modules : ${EVAL_MODULES.join(', ')}

Base locale exigée (127.0.0.1, localhost ou ::1) ; refusé en production.
Voir docs/recette/assistant-ia/EVALUATION.md.
`;

export function parseEvalArgs(argv: readonly string[]): ParsedEvalArgs {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) return { help: true };

  let tenantId = '';
  let userId = '';
  const modules: EvalModule[] = [];
  const ids: string[] = [];
  let limit: number | undefined;
  let outDir: string | undefined;
  let real = false;
  let oraclesOnly = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = (): string => {
      const next = argv[(index += 1)];
      if (!next || next.startsWith('--')) throw new Error(`Valeur manquante après ${arg}.`);
      return next;
    };
    switch (arg) {
      case '--tenant':
        tenantId = value();
        break;
      case '--user':
        userId = value();
        break;
      case '--module': {
        const module = value();
        if (!(EVAL_MODULES as readonly string[]).includes(module)) {
          throw new Error(`Module inconnu : ${module} (${EVAL_MODULES.join(', ')}).`);
        }
        modules.push(module as EvalModule);
        break;
      }
      case '--id':
        ids.push(value());
        break;
      case '--limit': {
        limit = Number(value());
        if (!Number.isInteger(limit) || limit < 1) throw new Error('--limit attend un entier positif.');
        break;
      }
      case '--sortie':
        outDir = value();
        break;
      case '--reel':
        real = true;
        break;
      case '--oracles-seuls':
        oraclesOnly = true;
        break;
      default:
        throw new Error(`Option inconnue : ${arg}.`);
    }
  }
  if (!tenantId) throw new Error('--tenant est obligatoire.');
  if (!userId) throw new Error('--user est obligatoire.');
  return { help: false, options: { tenantId, userId, modules, ids, limit, outDir, real, oraclesOnly } };
}

export function assertNotProduction(nodeEnv: string | undefined): void {
  if (nodeEnv?.trim().toLowerCase() === 'production') {
    throw new Error("Le banc d'évaluation est interdit en production (NODE_ENV=production).");
  }
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** Base sur ce poste seulement ; `?host=` (qui remplace l'hôte) doit l'être aussi. */
export function isLocalDatabaseUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (!/^postgres(ql)?:$/.test(parsed.protocol)) return false;
    const override = parsed.searchParams.get('host');
    return LOCAL_HOSTS.has(parsed.hostname.toLowerCase()) && (override === null || LOCAL_HOSTS.has(override));
  } catch {
    return false;
  }
}
