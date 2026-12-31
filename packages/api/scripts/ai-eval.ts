/**
 * Banc d'évaluation de l'assistant ImmoCopilot (docs/recette/assistant-ia/EVALUATION.md).
 *
 *   npm run ai:eval -- --help
 *
 * Seuls des modules purs sont importés statiquement : l'aide s'affiche sans base
 * ni `.env`. Aucune donnée ni texte de conversation n'est écrit dans la console.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import {
  assertNotProduction,
  EVAL_HELP,
  isLocalDatabaseUrl,
  parseEvalArgs,
  type EvalOptions
} from '../src/lib/ai/eval/options';
import type { EvalDb } from '../src/lib/ai/eval/oracle';
import type { EvalTally } from '../src/lib/ai/eval/report';
import type { EvalCategory, EvalQuestion, EvalResult } from '../src/lib/ai/eval/types';

const QUESTION_TIMEOUT_MS = 180_000;

const print = (line: string): void => void process.stdout.write(`${line}\n`);
const printError = (line: string): void => void process.stderr.write(`${line}\n`);

/** Les journaux de l'application (SQL, erreurs avec valeurs) ne sortent pas sur la console du banc. */
function muteConsole(): void {
  const silent = (): void => undefined;
  console.log = silent;
  console.info = silent;
  console.debug = silent;
  console.warn = silent;
  console.error = silent;
}

/** Message technique sans donnée : le nôtre, sinon le seul nom (et code) de l'erreur. */
function technical(error: unknown): string {
  if (!(error instanceof Error)) return 'erreur inconnue';
  if (error.name === 'OracleError') return error.message;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? `${error.name} ${code}` : error.name;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

function selectQuestions(bank: readonly EvalQuestion[], options: EvalOptions): EvalQuestion[] {
  const unknown = options.ids.filter(id => !bank.some(question => question.id === id));
  if (unknown.length > 0) throw new Error(`Question inconnue : ${unknown.join(', ')}.`);
  const selected = bank.filter(
    question =>
      (options.modules.length === 0 || options.modules.includes(question.module)) &&
      (options.ids.length === 0 || options.ids.includes(question.id))
  );
  if (selected.length === 0) throw new Error('Aucune question ne correspond aux filtres.');
  return selected.slice(0, options.limit);
}

export async function run(options: EvalOptions): Promise<number> {
  assertNotProduction(process.env.NODE_ENV);
  // La passerelle (`call_read`) rappelle l'API sur `env.PORT` : port libre choisi avant de lire la configuration.
  const port = await freePort();
  process.env.PORT = String(port);

  const { env } = await import('../src/config/env');
  assertNotProduction(env.NODE_ENV);
  assertNotProduction(process.env.NODE_ENV);
  if (!isLocalDatabaseUrl(env.DATABASE_URL)) {
    throw new Error("DATABASE_URL ne désigne pas une base locale : le banc refuse de s'exécuter.");
  }
  if (env.AI_ASSISTANT_SQL_URL && !isLocalDatabaseUrl(env.AI_ASSISTANT_SQL_URL)) {
    throw new Error("AI_ASSISTANT_SQL_URL ne désigne pas une base locale : le banc refuse de s'exécuter.");
  }

  const { logger } = await import('../src/utils/logger');
  logger.silent = true;
  muteConsole();

  const { prisma, disconnectDatabase } = await import('../src/utils/database');
  let server: Server | undefined;
  try {
    const { EVAL_BANK } = await import('../src/lib/ai/eval/bank');
    const { computeExpected, prepareQuestion } = await import('../src/lib/ai/eval/oracle');
    const db = prisma as unknown as EvalDb;
    const { tenantId, userId } = options;
    const questions = selectQuestions(EVAL_BANK, options);

    const membership = await prisma.membership.findFirst({
      where: { tenantId, userId, status: 'ACTIVE' },
      select: { user: { select: { email: true, globalRole: true } } }
    });
    if (!membership) throw new Error("--user n'est pas un membre actif de l'agence --tenant.");
    const freshContext = () => ({ tenantId, userId, now: new Date(), params: {} });

    if (options.oraclesOnly) {
      const failed: string[] = [];
      let computed = 0;
      let noData = 0;
      for (const question of questions) {
        try {
          const prepared = await prepareQuestion(question, db, freshContext());
          if (!prepared) noData += 1;
          else if (question.oracle) {
            await computeExpected(question.oracle, db, prepared.context);
            computed += 1;
          }
        } catch (error) {
          failed.push(question.id);
          printError(`${question.id} : ${technical(error)}`);
        }
      }
      print(
        `${questions.length} questions : ${computed} valeurs attendues calculées, ${noData} sans donnée, ${failed.length} en erreur.`
      );
      if (failed.length > 0) print(`En erreur : ${failed.join(', ')}`);
      return failed.length > 0 ? 2 : 0;
    }

    const { resolveAvailableTools } = await import('../src/lib/ai/access-scope');
    const access = await resolveAvailableTools(userId, tenantId, true);
    // Comme une conversation non enregistrée : pas de proposition de suite.
    const tools = access.tools.filter(tool => tool.name !== 'propose_follow_up');
    if (tools.length === 0) throw new Error("Aucun outil de l'assistant n'est disponible pour cet utilisateur.");

    const { getLlmProvider } = await import('../src/lib/ai/providers');
    const { FakeProvider } = await import('../src/lib/ai/providers/fake-provider');
    const provider = options.real ? await getLlmProvider('standard') : new FakeProvider();
    if (!provider || (options.real && provider.id === 'fake')) {
      throw new Error('--reel : aucun fournisseur réel utilisable dans la configuration.');
    }
    print(
      options.real
        ? `${questions.length} questions avec le fournisseur ${provider.id} : au moins un appel PAYANT par étape.`
        : `${questions.length} questions avec le faux fournisseur (aucun appel externe).`
    );

    const { runChat } = await import('../src/lib/ai/orchestrator');
    const { createCollector, countingProvider } = await import('../src/lib/ai/eval/observe');
    const { classifyResponse } = await import('../src/lib/ai/eval/classify');
    const { buildReport, renderMarkdown, reviewOf } = await import('../src/lib/ai/eval/report');
    const { runWithTenantContext } = await import('../src/utils/tenant-context');
    const { runWithAssistantLanguage } = await import('../src/i18n');
    const { generateAccessToken } = await import('../src/utils/jwt-utils');
    const { default: app } = await import('../src/app');
    server = await new Promise<Server>((resolve, reject) => {
      const listening: Server = app.listen(port, '127.0.0.1', () => resolve(listening));
      listening.once('error', reject);
    });

    const results: EvalResult[] = [];
    let oracleErrors = 0;
    for (const question of questions) {
      const result: EvalResult = {
        id: question.id,
        module: question.module,
        type: question.type,
        question: question.question,
        tools: [],
        durationMs: 0,
        providerCalls: 0
      };
      results.push(result);
      if (!access.permissions.has(question.permission)) {
        result.skipped = 'non jouée : permission absente';
        continue;
      }
      let text: string;
      let expected: Awaited<ReturnType<typeof computeExpected>> | null = null;
      try {
        const prepared = await prepareQuestion(question, db, freshContext());
        if (!prepared) {
          result.skipped = 'non jouée : aucune donnée';
          continue;
        }
        text = prepared.text;
        if (question.oracle) expected = await computeExpected(question.oracle, db, prepared.context);
      } catch (error) {
        oracleErrors += 1;
        result.skipped = 'non jouée : valeur attendue incalculable';
        printError(`${question.id} : ${technical(error)}`);
        continue;
      }

      const collector = createCollector();
      const counted = countingProvider(provider);
      const startedAt = Date.now();
      let doneReason: Parameters<typeof collector.observation>[0];
      try {
        // Jeton court, propre à la question : jamais écrit ni affiché.
        const token = generateAccessToken(
          { userId, email: membership.user.email, globalRole: membership.user.globalRole },
          { expiresInSeconds: 300 }
        );
        doneReason = await runWithTenantContext({ tenantId, userId }, () =>
          runWithAssistantLanguage('fr', () =>
            runChat({
              provider: counted.provider,
              tenantId,
              userId,
              permissions: access.permissions,
              tools,
              unavailableFeatures: access.unavailableFeatures,
              messages: [{ role: 'user', content: text }],
              pageContext: null,
              conversationId: randomUUID(),
              requestId: randomUUID(),
              signal: AbortSignal.timeout(QUESTION_TIMEOUT_MS),
              loopbackHeaders: () => ({ Authorization: `Bearer ${token}` }),
              emit: event => collector.emit(event)
            })
          )
        );
      } catch {
        doneReason = 'exception';
      }
      const observation = collector.observation(doneReason, Date.now() - startedAt, counted.calls());
      result.durationMs = observation.durationMs;
      result.providerCalls = observation.providerCalls;
      result.tools = [...new Set(observation.toolStatuses.map(status => status.tool))];
      try {
        // Le texte joué, noms propres compris : sinon le classement les prendrait pour des inconnus.
        result.verdict = classifyResponse({ ...question, question: text }, observation, expected);
        if (result.verdict.category === 'a_relire') result.review = reviewOf(text, expected, observation);
      } catch (error) {
        result.verdict = {
          category: 'erreur',
          reason: `classement impossible (${technical(error)})`,
          verification: expected ? 'oracle' : 'structure'
        };
      }
    }

    const report = buildReport(results, {
      generatedAt: new Date().toISOString(),
      provider: provider.id,
      notes: options.real ? [] : ['Faux fournisseur : les scores ne mesurent pas la qualité des réponses.']
    });
    const outDir = options.outDir ? path.resolve(options.outDir) : path.resolve(__dirname, '..', 'coverage', 'ai-eval');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, 'rapport.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    writeFileSync(path.join(outDir, 'rapport.md'), renderMarkdown(report), 'utf8');

    printSummary(results, report.global);
    print(`Rapport : ${path.join(outDir, 'rapport.md')}`);
    if (report.toReview.length > 0)
      print("Il contient des données de l'agence (réponses à relire) : ne pas le partager.");
    return oracleErrors > 0 ? 2 : 0;
  } finally {
    server?.closeAllConnections();
    server?.close();
    // Vide aussi la file d'audit avant de fermer la base.
    await disconnectDatabase();
  }
}

function printSummary(results: readonly EvalResult[], global: EvalTally): void {
  const played = results.filter(result => result.verdict);
  const count = (category: EvalCategory) => played.filter(result => result.verdict?.category === category).length;
  print(`Jouées : ${played.length} ; non jouées : ${results.length - played.length}.`);
  const percent = (share: number | null) => (share === null ? 'non mesuré' : `${Math.round(share * 100)} %`);
  print(
    `Taux de réussite : ${percent(global.score)} des réponses tranchées ; à relire : ${percent(global.reviewShare)}.`
  );
  print(
    `juste ${count('juste')}, partielle ${count('partielle')}, question en retour ${count('question_en_retour')}, ` +
      `fausse ${count('fausse')}, erreur ${count('erreur')}, à relire ${count('a_relire')}.`
  );
  const failed = played.filter(result => ['fausse', 'erreur'].includes(result.verdict?.category ?? ''));
  if (failed.length > 0) print(`En échec : ${failed.map(result => result.id).join(', ')}`);
}

async function main(): Promise<number> {
  const parsed = parseEvalArgs(process.argv.slice(2));
  if (parsed.help) {
    print(EVAL_HELP);
    return 0;
  }
  return run(parsed.options);
}

// Importé par les tests (`run`) : le lanceur ne démarre que s'il est exécuté.
if (require.main === module) {
  // `process.exit` : l'import de l'app laisse des minuteries qui retiendraient le processus.
  main().then(
    code => process.exit(code),
    (error: unknown) => {
      // Nos refus sont des `Error` simples ; le reste (base, bibliothèque) ne montre que son nom.
      printError(error instanceof Error && error.name === 'Error' ? error.message : technical(error));
      process.exit(1);
    }
  );
}
