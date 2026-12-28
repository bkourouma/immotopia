import { buildReport, renderMarkdown, reviewOf } from '../../src/lib/ai/eval/report';
import type { EvalCategory, EvalModule, EvalObservation, EvalResult } from '../../src/lib/ai/eval/types';

const result = (
  id: string,
  module: EvalModule,
  category?: EvalCategory,
  extra: Partial<EvalResult> = {}
): EvalResult => ({
  id,
  module,
  type: 'compte',
  question: 'Combien pour {residence} | détail ?',
  ...(category ? { verdict: { category, reason: 'nombre attendu absent', verification: 'oracle' as const } } : {}),
  tools: ['search_leases'],
  durationMs: 10,
  providerCalls: category ? 2 : 0,
  ...extra
});

const report = buildReport(
  [
    result('loc-001', 'gestion_locative', 'juste'),
    result('loc-002', 'gestion_locative', 'fausse'),
    result('loc-003', 'gestion_locative', undefined, { skipped: 'permission absente' }),
    result('crm-001', 'crm', 'partielle', {
      verdict: { category: 'partielle', reason: '1 lignes sur 2', verification: 'structure' }
    })
  ],
  { generatedAt: '2026-12-28T00:00:00Z', provider: 'fake', notes: ['essai'] }
);

describe('rapport du banc', () => {
  it('calcule les scores, hors non jouées', () => {
    expect(report.global).toMatchObject({ played: 3, juste: 1, fausse: 1, partielle: 1, skipped: 1 });
    expect(report.modules.gestion_locative.score).toBe(0.5);
    expect(report.modules.syndic.score).toBeNull();
    expect(Object.keys(report.modules)).toHaveLength(9);
    expect(report.structureOnly).toBe(1);
    expect(report.providerCalls).toBe(6);
    expect(report.failures.map(f => f.id)).toEqual(['loc-002', 'crm-001']);
    expect(report.skipped).toEqual([{ id: 'loc-003', module: 'gestion_locative', reason: 'permission absente' }]);
  });

  it('taux sur les seules réponses tranchées, part à relire à côté', () => {
    const categories: EvalCategory[] = [
      'juste',
      'juste',
      'juste',
      'fausse',
      'a_relire',
      'a_relire',
      'partielle',
      'erreur'
    ];
    const mixed = buildReport(
      categories.map((category, i) => result(`crm-00${i}`, 'crm', category)),
      { generatedAt: 'd', provider: 'fake', notes: [] }
    );
    expect(mixed.global).toMatchObject({ played: 8, a_relire: 2, score: 0.75, reviewShare: 0.25 });
    expect(mixed.failures.map(f => f.category)).toEqual(['fausse', 'partielle', 'erreur']);
    expect(mixed.toReview).toHaveLength(2);
    const markdown = renderMarkdown(mixed);
    expect(markdown).toContain('Taux de réussite : 75 % (3 justes sur 4 tranchées');
    expect(markdown).toContain('Part à relire : 25 % (2 sur 8 jouées)');
    expect(markdown).toContain('Taux provisoire');

    // Que des réponses à relire : aucun taux, surtout pas 100 %.
    const unclear = buildReport([result('crm-001', 'crm', 'a_relire')], {
      generatedAt: 'd',
      provider: 'fake',
      notes: []
    });
    expect(unclear.global).toMatchObject({ score: null, reviewShare: 1 });
  });

  it('à relire : question jouée, attendu et réponse, pour cette catégorie seulement', () => {
    const observation: EvalObservation = {
      text: 'Première ligne.\n# Titre de la réponse',
      artifacts: [{ kind: 'table', id: 't', title: 'Baux', columns: [], rows: [{ nom: 'Awa Koné', loyer: 250000 }] }],
      events: [{ type: 'property_results', items: [], total: 4 }],
      toolStatuses: [],
      doneReason: 'end_turn',
      durationMs: 1,
      providerCalls: 1
    };
    const review = reviewOf(
      'Combien pour Résidence Soleil ?',
      { kind: 'list', total: 1, items: [['Awa Koné', 'BAIL-1']] },
      observation
    );
    const markdown = renderMarkdown(
      buildReport(
        [
          result('syn-001', 'syndic', 'a_relire', { review }),
          result('syn-002', 'syndic', 'fausse', { review: { question: 'q', expected: 'e', answer: 'Moussa Diallo' } })
        ],
        { generatedAt: 'd', provider: 'fake', notes: [] }
      )
    );
    expect(markdown).toContain('- Question : Combien pour Résidence Soleil ?');
    expect(markdown).toContain('- Attendu : 1 ligne(s) : Awa Koné / BAIL-1');
    expect(markdown).toContain('  > Première ligne.\n  > # Titre de la réponse');
    expect(markdown).toContain('[Tableau « Baux »] Awa Koné, 250000');
    expect(markdown).toContain('[Biens trouvés] 4');
    expect(markdown).toContain('ne pas partager ni committer');
    expect(markdown).not.toContain('Moussa Diallo');
  });

  it('isole les justes sur résultat attendu vide et liste toutes les questions jouées', () => {
    const empty = buildReport(
      [
        result('loc-001', 'gestion_locative', 'juste', {
          verdict: { category: 'juste', reason: 'absence annoncée', verification: 'oracle', emptyExpected: true }
        }),
        result('loc-002', 'gestion_locative', 'juste'),
        result('loc-003', 'gestion_locative', undefined, { skipped: 'permission absente' })
      ],
      { generatedAt: 'd', provider: 'fake', notes: [] }
    );
    expect(empty.global.justeOnEmpty).toBe(1);
    expect(empty.modules.gestion_locative.justeOnEmpty).toBe(1);
    expect(empty.results).toEqual([
      {
        id: 'loc-001',
        module: 'gestion_locative',
        category: 'juste',
        verification: 'oracle',
        reason: 'absence annoncée',
        emptyExpected: true,
        tools: ['search_leases']
      },
      expect.objectContaining({ id: 'loc-002', category: 'juste', emptyExpected: false })
    ]);
    const markdown = renderMarkdown(empty);
    expect(markdown).toContain('2 justes sur 2 tranchées, dont 1 sur résultat attendu vide');
    expect(markdown).toContain('| 2 (dont 1 sur résultat attendu vide) |');
    expect(markdown).toContain('mesurent peu');
  });

  it('rend un Markdown échappé, sans autre donnée que celles prévues', () => {
    const extra = { ...result('adm-001', 'administration', 'erreur'), answer: 'Awa Koné', expected: 1250000 };
    const markdown = renderMarkdown(buildReport([extra], { generatedAt: 'd', provider: 'fake', notes: [] }));
    expect(markdown).toContain('{residence} \\| détail');
    expect(markdown).toContain('| syndic | non mesuré |');
    expect(markdown).not.toMatch(/Awa|1250000/);
    expect(renderMarkdown(report)).toContain('| gestion_locative | 50 % |');
  });
});
