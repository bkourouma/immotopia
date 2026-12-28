import { run } from '../../scripts/ai-eval';
import type { LlmProvider, LlmTurnResult } from '../../src/lib/ai/contracts';
import { countingProvider, createCollector } from '../../src/lib/ai/eval/observe';
import {
  assertNotProduction,
  EVAL_HELP,
  isLocalDatabaseUrl,
  parseEvalArgs,
  type EvalOptions
} from '../../src/lib/ai/eval/options';

const base = ['--tenant', 't-1', '--user', 'u-1'];

describe('lanceur du banc', () => {
  it('affiche l’aide sans argument ou avec --help', () => {
    expect(parseEvalArgs([])).toEqual({ help: true });
    expect(parseEvalArgs(['--tenant', 't-1', '--help'])).toEqual({ help: true });
    expect(parseEvalArgs(['-h'])).toEqual({ help: true });
    expect(EVAL_HELP).toContain('--oracles-seuls');
  });

  it('exige l’agence et l’utilisateur, sans fournisseur réel par défaut', () => {
    expect(() => parseEvalArgs(['--user', 'u-1'])).toThrow('--tenant');
    expect(() => parseEvalArgs(['--tenant', 't-1'])).toThrow('--user');
    expect(parseEvalArgs(base)).toMatchObject({
      help: false,
      options: { tenantId: 't-1', userId: 'u-1', real: false, oraclesOnly: false, modules: [], ids: [] }
    });
  });

  it('lit les filtres répétables et refuse les valeurs inconnues', () => {
    expect(
      parseEvalArgs([...base, '--module', 'crm', '--module', 'syndic', '--id', 'crm-001', '--limit', '3', '--reel'])
    ).toMatchObject({ options: { modules: ['crm', 'syndic'], ids: ['crm-001'], limit: 3, real: true } });
    expect(() => parseEvalArgs([...base, '--module', 'autre'])).toThrow('Module inconnu');
    expect(() => parseEvalArgs([...base, '--limit', '0'])).toThrow('--limit');
    expect(() => parseEvalArgs([...base, '--sortie'])).toThrow('Valeur manquante');
    expect(() => parseEvalArgs([...base, '--inconnue'])).toThrow('Option inconnue');
  });

  it('refuse la production et une base distante', () => {
    expect(() => assertNotProduction('production')).toThrow('interdit en production');
    expect(() => assertNotProduction('development')).not.toThrow();
    expect(() => assertNotProduction(undefined)).not.toThrow();
    expect(isLocalDatabaseUrl('postgresql://u:p@localhost:5432/db')).toBe(true);
    expect(isLocalDatabaseUrl('postgresql://u:p@[::1]:5432/db')).toBe(true);
    expect(isLocalDatabaseUrl('postgresql://u:p@db.example.com:5432/db')).toBe(false);
    expect(isLocalDatabaseUrl('postgresql://u:p@localhost/db?host=db.example.com')).toBe(false);
    expect(isLocalDatabaseUrl('pas une url')).toBe(false);
  });

  it('collecte le texte, les artefacts, les statuts d’outils et l’erreur', () => {
    const collector = createCollector();
    collector.emit({ type: 'text_delta', text: 'Bon' });
    collector.emit({ type: 'text_delta', text: 'jour' });
    collector.emit({ type: 'tool_status', tool: 'list_contacts', status: 'started' });
    collector.emit({ type: 'tool_status', tool: 'list_contacts', status: 'succeeded' });
    collector.emit({ type: 'artifact', artifact: { kind: 'markdown', id: 'a', title: 'T', content: 'c' } });
    collector.emit({ type: 'error', code: 'INTERNAL', message: 'm', retryable: false });

    expect(collector.observation('error', 12, 2)).toMatchObject({
      text: 'Bonjour',
      artifacts: [{ kind: 'markdown', id: 'a' }],
      toolStatuses: [{ tool: 'list_contacts', status: 'succeeded' }],
      errorCode: 'INTERNAL',
      doneReason: 'error',
      durationMs: 12,
      providerCalls: 2
    });
  });

  it('compte les appels au fournisseur', async () => {
    const turn: LlmTurnResult = { stopReason: 'end_turn', assistantContent: [], toolCalls: [] };
    const provider: LlmProvider = { id: 'fake', runTurn: async () => turn };
    const counted = countingProvider(provider);
    const request = { system: '', messages: [], tools: [], maxOutputTokens: 1 };
    await counted.provider.runTurn(request, () => undefined, new AbortController().signal);
    await counted.provider.runTurn(request, () => undefined, new AbortController().signal);
    expect(counted.provider.id).toBe('fake');
    expect(counted.calls()).toBe(2);
  });
});

/*
 * Ordre des gardes de `run`, sans base : chaque module chargé à la demande par le
 * lanceur est remplacé et consigne son chargement et ses appels dans `events`.
 */
const LOCAL_URL = 'postgresql://test:test@localhost:5432/test_db';

const mockLauncher = {
  events: [] as string[],
  env: { NODE_ENV: 'test', DATABASE_URL: '', AI_ASSISTANT_SQL_URL: undefined as string | undefined },
  onEnvLoad: (): void => undefined,
  provider: null as { id: string } | null
};

jest.mock('../../src/config/env', () => {
  mockLauncher.events.push('load:env');
  mockLauncher.onEnvLoad();
  return { env: mockLauncher.env };
});
jest.mock('../../src/utils/logger', () => {
  mockLauncher.events.push('load:logger');
  return { logger: { silent: false } };
});
jest.mock('../../src/utils/database', () => {
  mockLauncher.events.push('load:database');
  return {
    prisma: {
      membership: {
        findFirst: async () => {
          mockLauncher.events.push('query:membership');
          return { user: { email: 'membre@example.test', globalRole: 'USER' } };
        }
      }
    },
    disconnectDatabase: async () => {
      mockLauncher.events.push('disconnect');
    }
  };
});
jest.mock('../../src/lib/ai/eval/bank', () => ({ EVAL_BANK: [{ id: 'q-1', module: 'crm' }] }));
jest.mock('../../src/lib/ai/eval/oracle', () => ({ computeExpected: jest.fn(), prepareQuestion: jest.fn() }));
jest.mock('../../src/lib/ai/access-scope', () => ({
  resolveAvailableTools: async () => {
    mockLauncher.events.push('call:resolveAvailableTools');
    return { tools: [{ name: 'list_contacts' }], permissions: new Set<string>(), unavailableFeatures: [] };
  }
}));
jest.mock('../../src/lib/ai/providers', () => ({
  getLlmProvider: async () => {
    mockLauncher.events.push('call:getLlmProvider');
    return mockLauncher.provider;
  }
}));
jest.mock('../../src/lib/ai/providers/fake-provider', () => ({
  FakeProvider: class {
    readonly id = 'fake';
    constructor() {
      mockLauncher.events.push('new:FakeProvider');
    }
  }
}));
// Première étape après le choix du fournisseur : arrêt volontaire avant l'app et `runChat`.
jest.mock('../../src/lib/ai/orchestrator', () => {
  mockLauncher.events.push('load:orchestrator');
  throw new Error('arrêt volontaire');
});
jest.mock('../../src/app', () => {
  mockLauncher.events.push('load:app');
  return { __esModule: true, default: { listen: () => mockLauncher.events.push('call:listen') } };
});

describe('ordre des gardes du lanceur', () => {
  const options: EvalOptions = {
    tenantId: 't-1',
    userId: 'u-1',
    modules: [],
    ids: [],
    real: false,
    oraclesOnly: false
  };
  const savedEnv = { ...process.env };
  const savedConsole = {
    log: console.log,
    info: console.info,
    debug: console.debug,
    warn: console.warn,
    error: console.error
  };
  let stdout: jest.SpyInstance;

  beforeEach(() => {
    jest.resetModules();
    mockLauncher.events = [];
    mockLauncher.env = { NODE_ENV: 'test', DATABASE_URL: LOCAL_URL, AI_ASSISTANT_SQL_URL: undefined };
    mockLauncher.onEnvLoad = () => undefined;
    mockLauncher.provider = null;
    stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stdout.mockRestore();
    Object.assign(console, savedConsole);
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  });

  const refusal = async (overrides: Partial<EvalOptions> = {}): Promise<string> => {
    try {
      await run({ ...options, ...overrides });
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error('le lanceur aurait dû refuser');
  };

  it('refuse la production avant de charger la configuration', async () => {
    process.env.NODE_ENV = 'production';

    expect(await refusal()).toContain('interdit en production');
    expect(mockLauncher.events).toEqual([]);
  });

  it('refuse la production lue dans la configuration avant de charger la base', async () => {
    mockLauncher.env.NODE_ENV = 'production';

    expect(await refusal()).toContain('interdit en production');
    expect(mockLauncher.events).toEqual(['load:env']);
  });

  it('refuse la production posée dans process.env par le chargement de la configuration', async () => {
    mockLauncher.onEnvLoad = () => {
      process.env.NODE_ENV = 'production';
    };

    expect(await refusal()).toContain('interdit en production');
    expect(mockLauncher.events).toEqual(['load:env']);
  });

  it.each(['DATABASE_URL', 'AI_ASSISTANT_SQL_URL'] as const)(
    'refuse une %s non locale avant la base, sans écrire l’URL',
    async name => {
      mockLauncher.env[name] = 'postgresql://compte:motdepasse@db.example.com:5432/distante';

      const message = await refusal();

      expect(message).toContain(`${name} ne désigne pas une base locale`);
      expect(message).not.toMatch(/postgresql:|compte|motdepasse|example\.com|distante/);
      expect(mockLauncher.events).toEqual(['load:env']);
    }
  );

  it.each([
    ['aucun fournisseur', null],
    ['le faux fournisseur', { id: 'fake' }]
  ])('refuse --reel avec %s avant l’app et la conversation', async (_label, provider) => {
    mockLauncher.provider = provider;

    expect(await refusal({ real: true })).toContain('aucun fournisseur réel');
    expect(mockLauncher.events).toContain('call:getLlmProvider');
    expect(mockLauncher.events).not.toContain('new:FakeProvider');
    expect(mockLauncher.events).not.toContain('load:orchestrator');
    expect(mockLauncher.events).not.toContain('load:app');
    expect(mockLauncher.events).not.toContain('call:listen');
    expect(mockLauncher.events.at(-1)).toBe('disconnect');
  });

  it('passe la garde avec --reel et un fournisseur réel', async () => {
    mockLauncher.provider = { id: 'reel-simule' };

    expect(await refusal({ real: true })).toBe('arrêt volontaire');
    expect(mockLauncher.events).toContain('load:orchestrator');
  });

  it('n’appelle jamais getLlmProvider sans --reel', async () => {
    expect(await refusal()).toBe('arrêt volontaire');
    expect(mockLauncher.events).toEqual([
      'load:env',
      'load:logger',
      'load:database',
      'query:membership',
      'call:resolveAvailableTools',
      'new:FakeProvider',
      'load:orchestrator',
      'disconnect'
    ]);
  });
});
