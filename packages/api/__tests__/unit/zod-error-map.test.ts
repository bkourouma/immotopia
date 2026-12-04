/**
 * Carte d'erreurs Zod française (zod 4, `z.config({ customError })`) et aide
 * `typeErrors` de `lib/zod-compat.ts`. Les textes sont les clés de traduction :
 * ils ne changent pas avec la migration de zod 3 vers zod 4.
 */
import { z } from 'zod';
import '../../src/lib/zod-error-map';
import { typeErrors, unlessFieldsFailed, visibleIssues } from '../../src/lib/zod-compat';

function messages(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map(issue => issue.message);
}

/** Anomalies telles que les réponses 400 les rendent : `path` et `message`, longueurs masquées comprises. */
function visible(schema: z.ZodType, value: unknown): Array<{ path: string; message: string }> {
  const result = schema.safeParse(value);
  return result.success
    ? []
    : visibleIssues(result.error.issues).map(issue => ({ path: issue.path.join('.'), message: issue.message }));
}

describe('zod-error-map : messages français par défaut', () => {
  it('champ manquant', () => {
    expect(messages(z.object({ nom: z.string() }), {})).toEqual(['Ce champ est obligatoire.']);
  });

  it('mauvais type', () => {
    expect(messages(z.object({ nom: z.string() }), { nom: 12 })).toEqual([
      'Type invalide : string attendu, number reçu.'
    ]);
    expect(messages(z.string(), null)).toEqual(['Type invalide : string attendu, null reçu.']);
    expect(messages(z.string(), [])).toEqual(['Type invalide : string attendu, array reçu.']);
    expect(messages(z.number(), NaN)).toEqual(['Type invalide : number attendu, nan reçu.']);
    expect(messages(z.number().int(), 1.5)).toEqual(['Type invalide : integer attendu, float reçu.']);
  });

  it("valeur d'énumération inconnue", () => {
    expect(messages(z.enum(['a', 'b']), 'c')).toEqual(['Valeur invalide. Attendu : a, b, reçu « c ».']);
    expect(messages(z.literal('x'), 'y')).toEqual(['Valeur invalide, "x" attendu.']);
  });

  it('texte trop court ou trop long', () => {
    expect(messages(z.string().min(3), 'ab')).toEqual(['Le texte doit contenir au moins 3 caractère(s).']);
    expect(messages(z.string().max(1), 'ab')).toEqual(['Le texte doit contenir au plus 1 caractère(s).']);
    expect(messages(z.string().length(3), 'a')).toEqual(['Le texte doit contenir exactement 3 caractère(s).']);
  });

  it('tableau trop court', () => {
    expect(messages(z.array(z.string()).min(2), ['a'])).toEqual(['Le tableau doit contenir au moins 2 élément(s).']);
    expect(messages(z.array(z.string()).max(1), ['a', 'b'])).toEqual([
      'Le tableau doit contenir au plus 1 élément(s).'
    ]);
  });

  it('nombre trop petit ou trop grand', () => {
    expect(messages(z.number().min(5), 4)).toEqual(['Le nombre doit être supérieur ou égal à 5.']);
    expect(messages(z.number().positive(), 0)).toEqual(['Le nombre doit être supérieur à 0.']);
    expect(messages(z.number().max(5), 6)).toEqual(['Le nombre doit être inférieur ou égal à 5.']);
    expect(messages(z.number().multipleOf(5), 3)).toEqual(['Le nombre doit être un multiple de 5.']);
  });

  it('e-mail, URL et regex', () => {
    expect(messages(z.string().email(), 'x')).toEqual(['Adresse email invalide.']);
    expect(messages(z.string().url(), 'x')).toEqual(['URL invalide.']);
    expect(messages(z.string().regex(/^a$/), 'x')).toEqual(['Format invalide.']);
  });

  it('identifiant : uuid et guid donnent le même message', () => {
    expect(messages(z.string().uuid(), 'x')).toEqual(['Identifiant invalide.']);
    expect(messages(z.string().guid(), 'x')).toEqual(['Identifiant invalide.']);
  });

  it('le format souple accepte les identifiants des seeds, uuid() les refuse', () => {
    const seeds = ['00000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-00000000000a'];
    for (const id of seeds) {
      expect(z.string().guid().safeParse(id).success).toBe(true);
      expect(z.string().uuid().safeParse(id).success).toBe(false);
    }
  });

  it('clé non reconnue', () => {
    expect(messages(z.object({ a: z.string() }).strict(), { a: 'x', b: 1 })).toEqual(['Clé(s) non reconnue(s) : b.']);
  });

  it('union et discriminant', () => {
    expect(messages(z.union([z.string(), z.number()]), true)).toEqual(['Entrée invalide.']);
    const disc = z.discriminatedUnion('k', [z.object({ k: z.literal('a') }), z.object({ k: z.literal('b') })]);
    expect(messages(disc, { k: 'c' })).toEqual(['Valeur de discrimination invalide. Attendu : a, b.']);
  });

  it('date invalide et nombre infini', () => {
    expect(messages(z.date(), new Date('x'))).toEqual(['Date invalide.']);
    expect(messages(z.coerce.date(), 'abc')).toEqual(['Date invalide.']);
    expect(messages(z.number(), Infinity)).toEqual(['Le nombre doit être fini.']);
  });

  it('refine sans message et superRefine custom', () => {
    expect(
      messages(
        z.string().refine(() => false),
        'x'
      )
    ).toEqual(['Entrée invalide.']);
    const withParams = z
      .string()
      .superRefine((_value, ctx) => ctx.addIssue({ code: 'custom', params: { message: 'Texte P.' } }));
    expect(messages(withParams, 'x')).toEqual(['Texte P.']);
  });

  it('le message posé sur le schéma l’emporte', () => {
    expect(messages(z.string().min(3, 'Trop court.'), 'a')).toEqual(['Trop court.']);
    expect(messages(z.string('Texte requis.'), undefined)).toEqual(['Texte requis.']);
    expect(
      messages(
        z.string().refine(() => false, 'Refusé.'),
        'x'
      )
    ).toEqual(['Refusé.']);
  });
});

describe('typeErrors (remplace required_error / invalid_type_error)', () => {
  const schema = z.object({
    titre: z.string({ error: typeErrors({ required: 'Le titre est requis.', invalid: 'Titre invalide.' }) }).min(3),
    seulementRequis: z.string({ error: typeErrors({ required: 'Requis.' }) }).optional(),
    mode: z.enum(['A', 'B'], { error: typeErrors({ required: 'Mode requis.', invalid: 'Mode invalide.' }) })
  });

  it('absent -> required, mauvais type -> invalid', () => {
    expect(messages(schema, { mode: 'A' })).toEqual(['Le titre est requis.']);
    expect(messages(schema, { titre: 5, mode: 'A' })).toEqual(['Titre invalide.']);
  });

  it('une autre anomalie retombe sur la carte globale ou sur le message de la contrainte', () => {
    expect(messages(schema, { titre: 'ab', mode: 'A' })).toEqual(['Le texte doit contenir au moins 3 caractère(s).']);
    expect(messages(z.object({ n: z.number({ error: typeErrors({ required: 'N requis.' }) }) }), { n: 'x' })).toEqual([
      'Type invalide : number attendu, string reçu.'
    ]);
  });

  it('énumération : absent -> required, non-texte -> invalid, texte inconnu -> carte globale', () => {
    expect(messages(schema, { titre: 'abc' })).toEqual(['Mode requis.']);
    expect(messages(schema, { titre: 'abc', mode: 5 })).toEqual(['Mode invalide.']);
    expect(messages(schema, { titre: 'abc', mode: 'Z' })).toEqual(['Valeur invalide. Attendu : A, B, reçu « Z ».']);
  });
});

describe('zod-error-map : rétablit les messages de zod 3', () => {
  const mode = z.enum(['A', 'B']);

  it('énumération absente : champ obligatoire', () => {
    expect(messages(z.object({ mode }), {})).toEqual(['Ce champ est obligatoire.']);
    expect(messages(mode, undefined)).toEqual(['Ce champ est obligatoire.']);
  });

  it('énumération de mauvais type : type invalide, valeurs écrites comme zod 3', () => {
    expect(messages(mode, 1)).toEqual(["Type invalide : 'A' | 'B' attendu, number reçu."]);
    expect(messages(mode, null)).toEqual(["Type invalide : 'A' | 'B' attendu, null reçu."]);
    expect(messages(mode, ['A'])).toEqual(["Type invalide : 'A' | 'B' attendu, array reçu."]);
    expect(messages(mode, true)).toEqual(["Type invalide : 'A' | 'B' attendu, boolean reçu."]);
  });

  it('énumération : un texte inconnu reste une valeur invalide', () => {
    expect(messages(mode, 'Z')).toEqual(['Valeur invalide. Attendu : A, B, reçu « Z ».']);
  });

  it('énumération numérique : un nombre inconnu reste une valeur invalide, un texte aussi', () => {
    const numeric = z.nativeEnum({ UN: 1, DEUX: 2 } as const);
    expect(messages(numeric, 3)).toEqual(['Valeur invalide. Attendu : 1, 2, reçu « 3 ».']);
    expect(messages(numeric, 'x')).toEqual(['Valeur invalide. Attendu : 1, 2, reçu « x ».']);
    expect(messages(numeric, true)).toEqual(['Type invalide : 1 | 2 attendu, boolean reçu.']);
  });

  it('record de mauvais type : « object attendu », comme zod 3', () => {
    const record = z.record(z.string(), z.number());
    expect(messages(record, null)).toEqual(['Type invalide : object attendu, null reçu.']);
    expect(messages(record, 'x')).toEqual(['Type invalide : object attendu, string reçu.']);
    expect(messages(record, [])).toEqual(['Type invalide : object attendu, array reçu.']);
  });

  it('clé de record invalide : message de la clé, au chemin de la clé', () => {
    const fields = z.object({ fields: z.record(z.string().min(1).max(5), mode.nullable()) });
    expect(visible(fields, { fields: { '': 'A' } })).toEqual([
      { path: 'fields.', message: 'Le texte doit contenir au moins 1 caractère(s).' }
    ]);
    expect(visible(fields, { fields: { abcdefg: 'A' } })).toEqual([
      { path: 'fields.abcdefg', message: 'Le texte doit contenir au plus 5 caractère(s).' }
    ]);
    expect(visible(fields, { fields: { ok: 'Z' } })).toEqual([
      { path: 'fields.ok', message: 'Valeur invalide. Attendu : A, B, reçu « Z ».' }
    ]);
  });
});

describe('visibleIssues : liste des anomalies de zod 3', () => {
  it("un texte donné à un tableau borné : l'anomalie de longueur est masquée", () => {
    const schema = z.array(z.string()).max(2);
    const brut = schema.safeParse('abc');
    expect(brut.success ? [] : brut.error.issues.map(issue => issue.code)).toContain('too_big');
    expect(visible(schema, 'abc')).toEqual([{ path: '', message: 'Type invalide : array attendu, string reçu.' }]);
  });

  it('un tableau donné à un texte borné : seule l’anomalie de type reste', () => {
    expect(visible(z.string().min(20), [[]])).toEqual([
      { path: '', message: 'Type invalide : string attendu, array reçu.' }
    ]);
  });

  it("dans un objet : masque seulement au chemin exact de l'anomalie de type", () => {
    const schema = z.object({ a: z.string().min(3), b: z.string().min(3) });
    expect(visible(schema, { a: [], b: 'x' })).toEqual([
      { path: 'a', message: 'Type invalide : string attendu, array reçu.' },
      { path: 'b', message: 'Le texte doit contenir au moins 3 caractère(s).' }
    ]);
  });

  it('sans anomalie de type, la liste est inchangée', () => {
    const schema = z.object({ a: z.string().min(3).regex(/^z/) });
    const result = schema.safeParse({ a: 'x' });
    expect(result.success).toBe(false);
    if (!result.success) expect(visibleIssues(result.error.issues)).toEqual(result.error.issues);
  });
});

describe('unlessFieldsFailed : condition d’exécution d’un raffinement d’objet', () => {
  const day = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format.')
    .transform(value => new Date(value));
  const schema = z
    .object({ from: day.optional(), to: day.optional(), note: z.string().min(3).optional() })
    .refine(value => !value.from || !value.to || value.from.getTime() <= value.to.getTime(), {
      message: 'Ordre.',
      path: ['to'],
      when: unlessFieldsFailed('from', 'to')
    });

  it('un champ à transformation refusé : le raffinement ne lit pas la valeur brute', () => {
    expect(visible(schema, { from: 'x', to: 'y' })).toEqual([
      { path: 'from', message: 'Format.' },
      { path: 'to', message: 'Format.' }
    ]);
  });

  it('une contrainte refusée sur un autre champ n’empêche pas le raffinement, comme zod 3', () => {
    expect(visible(schema, { from: '2026-02-01', to: '2026-01-01', note: 'x' })).toEqual([
      { path: 'note', message: 'Le texte doit contenir au moins 3 caractère(s).' },
      { path: 'to', message: 'Ordre.' }
    ]);
  });

  it('champs valides : le raffinement s’applique', () => {
    expect(visible(schema, { from: '2026-02-01', to: '2026-01-01' })).toEqual([{ path: 'to', message: 'Ordre.' }]);
    expect(visible(schema, { from: '2026-01-01', to: '2026-02-01' })).toEqual([]);
  });
});
