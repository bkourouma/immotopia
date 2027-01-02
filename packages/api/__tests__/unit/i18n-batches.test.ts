import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Outil des lots de traduction (`scripts/i18n/batches.mjs`), exécuté pour de
 * vrai sur de petits dépôts jetables (`--root=`).
 */

const SCRIPT = path.resolve(__dirname, '..', '..', '..', '..', 'scripts', 'i18n', 'batches.mjs');
const WEB = 'apps/web/src/i18n/locales';
const API = 'packages/api/src/i18n/locales';

jest.setTimeout(60_000);

const tmpRoots: string[] = [];

afterAll(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true });
});

type Catalogs = Record<string, Record<string, string>>;

function makeRepo(files: Catalogs, eol = '\n'): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'immotopia-lots-'));
  tmpRoots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    write(root, relative, (JSON.stringify(content, null, 2) + '\n').replace(/\n/g, eol));
  }
  return root;
}

function write(root: string, relative: string, content: string): void {
  const target = path.join(root, ...relative.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

const raw = (root: string, relative: string) => fs.readFileSync(path.join(root, ...relative.split('/')), 'utf8');
const json = (root: string, relative: string) => JSON.parse(raw(root, relative)) as Record<string, string>;

function run(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args, `--root=${root}`], { encoding: 'utf8' });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

/** Lignes des lots exportés : [fichier, id, français, anglais], champs encore échappés. */
function lots(root: string): string[][] {
  const dir = path.join(root, 'out');
  return fs
    .readdirSync(dir)
    .filter(name => name.endsWith('.tsv') && !name.endsWith('.out.tsv'))
    .sort()
    .flatMap(name =>
      fs
        .readFileSync(path.join(dir, name), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(line => [name, ...line.split('\t')])
    );
}

const exportLots = (root: string, ...args: string[]) =>
  run(root, 'export', `--out=${path.join(root, 'out')}`, ...(args.length ? args : ['--lang=es']));
const importLots = (root: string, lang = 'es') =>
  run(root, 'import', `--lang=${lang}`, `--dir=${path.join(root, 'out')}`);

const FRENCH = ['Enregistrer', 'Ligne 1\nLigne 2\tfin \\ ici\r', 'Bonjour {{name}}'];

function sample(eol = '\n'): string {
  return makeRepo(
    {
      [`${WEB}/es/common.json`]: { [FRENCH[0]]: '', [FRENCH[1]]: '' },
      [`${WEB}/es/rental.json`]: { Enregistrer: '', 'Bonjour {{name}}': '' },
      [`${API}/es.json`]: { [FRENCH[1]]: '', 'Bail introuvable.': '' },
      [`${API}/es-assistant.json`]: { Enregistrer: '' },
      [`${WEB}/en/common.json`]: { Enregistrer: 'Save' }
    },
    eol
  );
}

describe('export / import', () => {
  it("fait l'aller-retour : dédoublonnage, échappements, 100 %, idempotence, CRLF conservé", () => {
    const root = sample('\r\n');
    expect(exportLots(root).status).toBe(0);
    const rows = lots(root);

    expect(rows.map(r => r[2]).sort()).toEqual(
      ['Enregistrer', 'Ligne 1\\nLigne 2\\tfin \\\\ ici\\r', 'Bonjour {{name}}', 'Bail introuvable.'].sort()
    );
    expect(rows.every(r => r.length === 4 && /^[0-9a-f]{8}$/.test(r[1]))).toBe(true);
    expect(rows.find(r => r[2] === 'Enregistrer')?.[3]).toBe('Save');
    // Un fichier par module, le texte partagé reste au premier module qui le porte.
    expect([...new Set(rows.map(r => r[0]))]).toEqual(['es-api-001.tsv', 'es-common-001.tsv', 'es-rental-001.tsv']);

    for (const [file, id, french] of rows) {
      fs.appendFileSync(path.join(root, 'out', file.replace('.tsv', '.out.tsv')), `${id}\t${french}\r\n`);
    }
    const first = importLots(root);
    expect(first.status).toBe(0);
    expect(json(root, `${WEB}/es/common.json`)[FRENCH[1]]).toBe(FRENCH[1]);
    expect(json(root, `${API}/es.json`)[FRENCH[1]]).toBe(FRENCH[1]);
    expect(json(root, `${API}/es-assistant.json`).Enregistrer).toBe('Enregistrer');
    expect(raw(root, `${API}/es.json`)).toContain('\r\n');

    const status = run(root, 'status', '--lang=es').out;
    expect(status).toContain('es : 7 / 7 (100 %)');
    expect(status).toContain('textes français uniques restant à traduire : 0');

    const before = raw(root, `${WEB}/es/common.json`);
    const second = importLots(root);
    expect(second.out).toContain('Aucun catalogue à modifier');
    expect(raw(root, `${WEB}/es/common.json`)).toBe(before);
  });

  it('découpe par --size, filtre --scope/--module et garde des ids stables sans toucher aux réponses', () => {
    const root = sample();
    exportLots(root, '--lang=es', '--size=1');
    const all = lots(root);
    expect(all).toHaveLength(4);
    const answered = all.find(r => r[0] === 'es-common-001.tsv') as string[];
    write(root, 'out/es-common-001.out.tsv', `${answered[1]}\tGuardar\n`);
    write(root, 'out/notes.tsv', 'à garder\n');
    write(root, 'out/es-common-009.tsv', 'étranger\n');

    exportLots(root, '--lang=es', '--scope=web', '--module=common');
    const again = lots(root);
    const produced = again.filter(r => r[0] !== 'es-common-009.tsv' && r[0] !== 'notes.tsv');
    expect(new Set(produced.map(r => r[0]))).toEqual(new Set(['es-common-002.tsv']));
    expect(produced.find(r => r[2] === answered[2])?.[1]).toBe(answered[1]);
    expect(raw(root, 'out/es-common-001.out.tsv')).toBe(`${answered[1]}\tGuardar\n`);
    // Les fichiers que l'outil n'a pas produits ne sont jamais détruits.
    expect(raw(root, 'out/notes.tsv')).toBe('à garder\n');
    expect(raw(root, 'out/es-common-009.tsv')).toBe('étranger\n');
    // La réponse d'un lot précédent reste importable.
    expect(importLots(root).status).toBe(0);
  });

  it('gère des catalogues absents', () => {
    const root = makeRepo({ [`${WEB}/en/common.json`]: { Enregistrer: 'Save' } });
    const result = exportLots(root, '--lang=wo');
    expect(result.status).toBe(0);
    expect(result.out).toContain('Aucun catalogue');
    expect(run(root, 'status', '--lang=wo').out).toContain('aucun catalogue');
  });

  it('refuse chaque ligne fautive avec son motif et applique les autres', () => {
    const keys = [
      'Bonjour {{name}}',
      '{{count}} chantier{{s}}',
      'Semaine S{{n}}',
      'Un <b>mot</b><br/>',
      'Total : ',
      'Vide',
      'Double',
      'Mal formée',
      'Bon',
      'Suffixe {{n}} jour{{s}}'
    ];
    const root = makeRepo({ [`${API}/es.json`]: Object.fromEntries(keys.map(k => [k, ''])) });
    exportLots(root);
    const id = new Map(lots(root).map(r => [r[2], r[1]]));
    const line = (key: string, value: string) => `${id.get(key)}\t${value}`;
    write(
      root,
      'out/es-api-001.out.tsv',
      [
        line('Bonjour {{name}}', 'Hola {{nombre}}'),
        line('{{count}} chantier{{s}}', 'obras{{s}}'),
        line('Semaine S{{n}}', 'Semana'),
        line('Un <b>mot</b><br/>', 'Una <b>palabra<br/>'),
        line('Total : ', 'Total:'),
        line('Vide', ''),
        line('Double', 'Doble'),
        line('Double', 'Duplo'),
        `${id.get('Mal formée')}`,
        'zzzzzzzz\tx',
        line('Bon', 'Bueno'),
        line('Suffixe {{n}} jour{{s}}', '{{n}} días')
      ].join('\n') + '\n'
    );

    const result = importLots(root);
    expect(result.status).toBe(1);
    const expected: [number, string][] = [
      [1, 'variable(s) manquante(s) : {{name}}'],
      [1, 'variable(s) en trop : {{nombre}}'],
      [2, 'variable(s) manquante(s) : {{count}}'],
      [3, 'variable(s) manquante(s) : {{n}}'],
      [4, 'balises différentes'],
      [5, 'espaces de bord'],
      [6, 'traduction vide'],
      [7, 'même id'],
      [8, 'même id'],
      [9, 'ligne mal formée'],
      [10, 'id inconnu'],
      [12, 'suffixe omis : {{s}}']
    ];
    for (const [number, reason] of expected) {
      expect(result.out).toMatch(
        new RegExp(`es-api-001\\.out\\.tsv:${number} \\w+ ${reason.replace(/[()[\]{}]/g, '\\$&')}`)
      );
    }
    const values = json(root, `${API}/es.json`);
    expect(Object.entries(values).filter(([, v]) => v !== '')).toEqual([
      ['Bon', 'Bueno'],
      ['Suffixe {{n}} jour{{s}}', '{{n}} días']
    ]);
  });

  it('avertit en zh sans refuser, sauf nom propre ou sigle ; --dry n’écrit rien', () => {
    const root = makeRepo({ [`${API}/zh.json`]: { Enregistrer: '', 'ImmoTopia PDF': '' } });
    exportLots(root, '--lang=zh');
    write(
      root,
      'out/zh-api-001.out.tsv',
      lots(root)
        .map(r => `${r[1]}\t${r[2]}`)
        .join('\n') + '\n'
    );
    const before = raw(root, `${API}/zh.json`);
    expect(run(root, 'import', '--lang=zh', `--dir=${path.join(root, 'out')}`, '--dry').status).toBe(0);
    expect(raw(root, `${API}/zh.json`)).toBe(before);

    const result = importLots(root, 'zh');
    expect(result.status).toBe(0);
    expect(result.out).toContain('Avertissements (1)');
    expect(json(root, `${API}/zh.json`)['ImmoTopia PDF']).toBe('ImmoTopia PDF');
  });
});

describe('prefill et utilisation', () => {
  it('remplit les vides sans écraser, priorité web puis api, et liste les conflits', () => {
    const root = makeRepo({
      [`${WEB}/es/common.json`]: { Enregistrer: 'Guardar', Bail: '' },
      [`${API}/es.json`]: { Enregistrer: 'Salvar', Bail: '' },
      [`${API}/es-assistant.json`]: { Enregistrer: '', Bail: 'Contrato' }
    });
    const exported = exportLots(root);
    expect(exported.out).toContain('déjà traduit(s) ailleurs');
    expect(lots(root)).toEqual([]);

    const result = run(root, 'prefill', '--lang=es');
    expect(result.status).toBe(0);
    expect(result.out).toContain('Conflits (1)');
    expect(json(root, `${WEB}/es/common.json`)).toEqual({ Enregistrer: 'Guardar', Bail: 'Contrato' });
    expect(json(root, `${API}/es.json`)).toEqual({ Enregistrer: 'Salvar', Bail: 'Contrato' });
    expect(json(root, `${API}/es-assistant.json`)).toEqual({ Enregistrer: 'Guardar', Bail: 'Contrato' });
  });

  it('donne à chaque paquet le texte de son propre assistant', () => {
    const root = makeRepo({
      [`${WEB}/es/common.json`]: { Bail: '' },
      [`${API}/es.json`]: { Bail: '' },
      [`${WEB}/assistant-es.json`]: { Bail: 'Arriendo' },
      [`${API}/es-assistant.json`]: { Bail: 'Contrato' }
    });
    expect(run(root, 'prefill', '--lang=es').status).toBe(0);
    expect(json(root, `${WEB}/es/common.json`)).toEqual({ Bail: 'Arriendo' });
    expect(json(root, `${API}/es.json`)).toEqual({ Bail: 'Contrato' });
  });

  it('sort en code 2 sur une mauvaise utilisation', () => {
    const root = makeRepo({});
    for (const args of [
      ['prefill', '--lang=en'],
      ['prefill', '--lang=fr'],
      ['prefill', '--lang=ar'],
      ['export', '--lang=es'],
      ['import', '--lang=es'],
      ['status', '--inconnu'],
      ['autre']
    ]) {
      expect(run(root, ...args).status).toBe(2);
    }
  });
});
