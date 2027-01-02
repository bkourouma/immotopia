/**
 * Lots de traduction des catalogues i18n (le texte francais est la cle, une
 * valeur vide = non traduit).
 *
 *   node scripts/i18n/batches.mjs export --lang=es [--scope=web|api|all] [--module=<nom>] [--size=250] --out=<dossier>
 *   node scripts/i18n/batches.mjs import --lang=es --dir=<dossier> [--dry]
 *   node scripts/i18n/batches.mjs prefill --lang=es [--dry]
 *   node scripts/i18n/batches.mjs status [--lang=es]
 *
 * Toutes les commandes acceptent --root=<racine du depot>.
 *
 * Lot : `id<TAB>francais<TAB>anglais`. Reponse `<lot>.out.tsv` :
 * `id<TAB>traduction`. Echappements : \n \r \t \\.
 *
 * Codes de sortie : 0 succes ; 1 lignes refusees a l'import (les lignes valides
 * sont appliquees) ou erreur d'execution ; 2 mauvaise utilisation.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, serialize, writeKeepingEol } from "./catalog.mjs";

const WRITABLE_LANGS = ["es", "zh", "wo"];
const STATUS_LANGS = ["es", "zh", "wo", "en", "ar"];
const TOOL = "immotopia-i18n-batches";
const WEB_DIR = "apps/web/src/i18n/locales";
const API_DIR = "packages/api/src/i18n/locales";

const OPTIONS = {
  export: ["lang", "scope", "module", "size", "out", "root"],
  import: ["lang", "dir", "dry", "root"],
  prefill: ["lang", "dry", "root"],
  status: ["lang", "root"],
};

class UsageError extends Error {}

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

/* ---------------------------------------------------------------- catalogues */

/**
 * Catalogues d'une langue, dans l'ordre de priorite : modules web, catalogue
 * API, puis assistant (web, API). Un fichier absent n'est pas liste.
 */
function loadCatalogs(root, lang) {
  const found = [];
  const add = (scope, module, rank, relative) => {
    const file = path.join(root, ...relative.split("/"));
    if (!fs.existsSync(file)) return;
    found.push({ scope, module, rank, relative, file, data: readJson(file) });
  };
  const webDir = path.join(root, ...WEB_DIR.split("/"), lang);
  if (fs.existsSync(webDir)) {
    for (const name of fs.readdirSync(webDir).sort(byName)) {
      if (!name.endsWith(".json") || name.endsWith(".orphans.json")) continue;
      const module = name.slice(0, -".json".length);
      add(
        "web",
        module,
        module === "assistant" ? 2 : 0,
        `${WEB_DIR}/${lang}/${name}`,
      );
    }
  }
  add("api", "api", 1, `${API_DIR}/${lang}.json`);
  add("web", "assistant", 2, `${WEB_DIR}/assistant-${lang}.json`);
  add("api", "assistant", 3, `${API_DIR}/${lang}-assistant.json`);
  // Tri stable : l'ordre d'ajout departage deux catalogues de meme rang.
  return found.sort((a, b) => a.rank - b.rank);
}

/** cle -> premiere traduction non vide, dans l'ordre de priorite. */
function translations(catalogs) {
  const map = new Map();
  for (const { data } of catalogs) {
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === "string" && value !== "" && !map.has(key))
        map.set(key, value);
    }
  }
  return map;
}

/** Textes sans aucune traduction dans la langue, et textes que `prefill` sait remplir. */
function pending(catalogs) {
  const known = translations(catalogs);
  const missing = new Set();
  const fillable = new Set();
  for (const { data } of catalogs) {
    for (const [key, value] of Object.entries(data)) {
      if (value !== "") continue;
      (known.has(key) ? fillable : missing).add(key);
    }
  }
  return { missing, fillable };
}

/* -------------------------------------------------------------- echappements */

const escapeField = (text) =>
  text
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");

/** null si la chaine contient un echappement inconnu. */
function unescapeField(text) {
  let valid = true;
  const out = text.replace(/\\([\s\S]?)/g, (match, code) => {
    if (code === "n") return "\n";
    if (code === "r") return "\r";
    if (code === "t") return "\t";
    if (code === "\\") return "\\";
    valid = false;
    return match;
  });
  return valid ? out : null;
}

/* ------------------------------------------------------------------- export */

/** 8 caracteres hexadecimaux du SHA-1 de la cle ; allonges en cas de collision. */
function assignIds(keys, previous) {
  const taken = new Map(Object.entries(previous));
  const ids = new Map();
  for (const key of [...keys].sort(byName)) {
    const hash = crypto.createHash("sha1").update(key, "utf8").digest("hex");
    let length = 8;
    while (
      taken.has(hash.slice(0, length)) &&
      taken.get(hash.slice(0, length)) !== key
    )
      length += 1;
    const id = hash.slice(0, length);
    taken.set(id, key);
    ids.set(key, id);
  }
  return ids;
}

const manifestPath = (dir, lang) => path.join(dir, `${lang}.manifest.json`);

function readManifest(dir, lang) {
  const file = manifestPath(dir, lang);
  if (!fs.existsSync(file)) return null;
  const manifest = readJson(file);
  if (manifest.tool !== TOOL || manifest.lang !== lang) {
    throw new Error(
      `${file} n'a pas été produit par cet outil pour « ${lang} » : rien n'est modifié.`,
    );
  }
  return manifest;
}

function runExport(root, { lang, scope = "all", module, size = "250", out }) {
  if (!["web", "api", "all"].includes(scope))
    throw new UsageError("--scope vaut web, api ou all.");
  if (!/^[1-9]\d*$/.test(size))
    throw new UsageError("--size attend un entier positif.");
  if (!out) throw new UsageError("--out=<dossier> est obligatoire.");
  const limit = Number(size);
  const dir = path.resolve(out);

  const catalogs = loadCatalogs(root, lang);
  const selected = catalogs.filter(
    (c) =>
      (scope === "all" || c.scope === scope) &&
      (!module || c.module === module),
  );
  if (module && catalogs.length && !selected.length) {
    throw new UsageError(`Module inconnu dans ce périmètre : ${module}.`);
  }

  const known = translations(catalogs);
  const english = translations(loadCatalogs(root, "en"));
  const groups = new Map();
  const seen = new Set();
  const fillable = new Set();
  for (const catalog of selected) {
    for (const [key, value] of Object.entries(catalog.data)) {
      if (value !== "") continue;
      if (known.has(key)) {
        fillable.add(key);
        continue;
      }
      if (seen.has(key)) continue;
      seen.add(key);
      if (!groups.has(catalog.module)) groups.set(catalog.module, []);
      groups.get(catalog.module).push(key);
    }
  }

  const previous = readManifest(dir, lang);
  // Correspondance cumulative : les reponses des lots precedents restent importables.
  const previousIds = previous?.ids ?? {};
  const ids = assignIds(seen, previousIds);
  fs.mkdirSync(dir, { recursive: true });
  for (const name of previous?.files ?? []) {
    if (name.endsWith(".out.tsv") || name !== path.basename(name)) continue;
    fs.rmSync(path.join(dir, name), { force: true });
  }

  const files = [];
  const allIds = { ...previousIds };
  for (const [group, keys] of groups) {
    let number = 0;
    for (let start = 0; start < keys.length; start += limit) {
      let name;
      let stem;
      // Un numero deja repondu, ou un fichier etranger a l'outil, n'est pas repris.
      do {
        number += 1;
        stem = `${lang}-${group}-${String(number).padStart(3, "0")}`;
        name = `${stem}.tsv`;
      } while (
        fs.existsSync(path.join(dir, name)) ||
        fs.existsSync(path.join(dir, `${stem}.out.tsv`))
      );
      const lines = keys.slice(start, start + limit).map((key) => {
        const id = ids.get(key);
        allIds[id] = key;
        return [id, escapeField(key), escapeField(english.get(key) ?? "")].join(
          "\t",
        );
      });
      fs.writeFileSync(path.join(dir, name), lines.join("\n") + "\n", "utf8");
      files.push(name);
    }
  }
  fs.writeFileSync(
    manifestPath(dir, lang),
    serialize({ tool: TOOL, lang, files, ids: allIds }),
    "utf8",
  );

  if (!catalogs.length)
    console.log(`Aucun catalogue « ${lang} » : rien à exporter.`);
  console.log(
    `Export ${lang} : ${seen.size} texte(s) unique(s) dans ${files.length} fichier(s) → ${dir}`,
  );
  for (const [group, keys] of groups)
    console.log(`  ${group} : ${keys.length}`);
  if (fillable.size) {
    console.log(
      `${fillable.size} texte(s) déjà traduit(s) ailleurs, non exporté(s) : lancer « prefill --lang=${lang} ».`,
    );
  }
  return 0;
}

/* ------------------------------------------------------------------- import */

const VARIABLE = /\{\{\s*([^{}]*?)\s*\}\}|(?<!\{)\{([A-Za-z_]\w*)\}(?!\})/g;

const variables = (text) =>
  new Set(
    [...text.matchAll(VARIABLE)].map((m) =>
      m[2] ? `{${m[2]}}` : `{{${m[1]}}}`,
    ),
  );

const tags = (text) =>
  (text.match(/<\/?(?:[A-Za-z][A-Za-z0-9]*|\d+)(?:\s[^<>]*)?\/?>|<\/?>/g) ?? [])
    .map((tag) => tag.replace(/\s*(\/?)>$/, "$1>"))
    .sort(byName);

/** Toutes les occurrences suivent une minuscule : suffixe de pluriel (« chantier{{s}} »). */
function isSuffix(source, variable) {
  if (!variable.startsWith("{{")) return false;
  const occurrences = [...source.matchAll(VARIABLE)].filter(
    (m) => !m[2] && `{{${m[1]}}}` === variable,
  );
  return occurrences.every((m) => /\p{Ll}$/u.test(source.slice(0, m.index)));
}

const PROPER_NAMES = new Set(
  (
    "Orange Money Wave Moov Excel Word Google Gmail Chrome Alliance Consultants PaySecureHub " +
    "Meta Twilio Stripe PayPal Visa Mastercard Abidjan Dakar Conakry"
  ).split(" "),
);

/**
 * Heuristique de l'avertissement zh : la source est tenue pour un nom propre ou
 * un sigle si chacun de ses mots (hors variables, balises, adresses) est tout en
 * majuscules (PDF, FCFA), porte une majuscule interne (ImmoTopia, WhatsApp),
 * est une lettre isolee ou figure dans PROPER_NAMES.
 */
function isNameOrAcronym(source) {
  const text = source
    .replace(VARIABLE, " ")
    .replace(/<[^<>]*>/g, " ")
    .replace(/\S+@\S+|https?:\S+/g, " ");
  return (text.match(/\p{L}+/gu) ?? []).every(
    (word) =>
      word.length === 1 ||
      word === word.toUpperCase() ||
      /^.+\p{Lu}/u.test(word) ||
      PROPER_NAMES.has(word),
  );
}

/** Raisons de refus d'une traduction, et avertissements. */
function checkTranslation(lang, source, translation) {
  const refusals = [];
  const warnings = [];
  if (translation.trim() === "")
    return { refusals: ["traduction vide"], warnings };
  const expected = variables(source);
  const actual = variables(translation);
  const missing = [...expected].filter((v) => !actual.has(v));
  const omitted = missing.filter((v) => isSuffix(source, v));
  const lost = missing.filter((v) => !omitted.includes(v));
  const extra = [...actual].filter((v) => !expected.has(v));
  if (lost.length)
    refusals.push(`variable(s) manquante(s) : ${lost.join(" ")}`);
  if (extra.length) refusals.push(`variable(s) en trop : ${extra.join(" ")}`);
  if (omitted.length) warnings.push(`suffixe omis : ${omitted.join(" ")}`);
  if (tags(source).join() !== tags(translation).join())
    refusals.push("balises différentes de la source");
  if (
    source.match(/^\s*/)[0] !== translation.match(/^\s*/)[0] ||
    source.match(/\s*$/)[0] !== translation.match(/\s*$/)[0]
  ) {
    refusals.push("espaces de bord différents de la source");
  }
  if (
    lang === "zh" &&
    !/\p{Script=Han}/u.test(translation) &&
    !isNameOrAcronym(source)
  ) {
    warnings.push("aucun caractère chinois dans la traduction");
  }
  return { refusals, warnings };
}

/** Ecrit les catalogues modifies ; `change` renvoie la nouvelle valeur ou undefined. */
function updateCatalogs(catalogs, dry, change) {
  const updated = [];
  for (const catalog of catalogs) {
    let count = 0;
    for (const [key, value] of Object.entries(catalog.data)) {
      const next = change(key, value, catalog);
      if (next === undefined || next === value) continue;
      catalog.data[key] = next;
      count += 1;
    }
    if (!count) continue;
    if (!dry) writeKeepingEol(catalog.file, serialize(catalog.data));
    updated.push({ relative: catalog.relative, count });
  }
  return updated;
}

function printUpdates(updated, dry) {
  for (const { relative, count } of updated) {
    console.log(
      `  ${relative} : ${count} valeur(s)${dry ? " (--dry, non écrit)" : ""}`,
    );
  }
}

function runImport(root, { lang, dir, dry }) {
  if (!dir) throw new UsageError("--dir=<dossier> est obligatoire.");
  const folder = path.resolve(dir);
  const manifest = readManifest(folder, lang);
  if (!manifest)
    throw new UsageError(
      `Manifeste ${lang}.manifest.json absent de ${folder}.`,
    );

  const responses = fs
    .readdirSync(folder)
    .filter((name) => name.startsWith(`${lang}-`) && name.endsWith(".out.tsv"))
    .sort(byName);

  const refusals = [];
  const warnings = [];
  const entries = new Map(); // id -> [{ where, translation }]
  for (const name of responses) {
    const raw = fs
      .readFileSync(path.join(folder, name), "utf8")
      .replace(/^\uFEFF/, "");
    raw.split("\n").forEach((line, index) => {
      const text = line.replace(/\r$/, "");
      if (text === "") return;
      const where = `${name}:${index + 1}`;
      const columns = text.split("\t");
      const refuse = (id, reason) => refusals.push(`${where} ${id} ${reason}`);
      if (columns.length !== 2)
        return refuse(
          columns[0],
          "ligne mal formée (attendu : id<TAB>traduction)",
        );
      const [id, field] = columns;
      if (!has(manifest.ids, id)) return refuse(id, "id inconnu");
      const translation = unescapeField(field);
      if (translation === null)
        return refuse(id, "ligne mal formée (échappement inconnu)");
      if (!entries.has(id)) entries.set(id, []);
      entries.get(id).push({ where, translation });
    });
  }

  const accepted = new Map(); // cle -> traduction
  for (const [id, list] of entries) {
    const key = manifest.ids[id];
    if (new Set(list.map((e) => e.translation)).size > 1) {
      for (const { where } of list)
        refusals.push(
          `${where} ${id} même id avec des traductions différentes`,
        );
      continue;
    }
    for (const { where, translation } of list) {
      const result = checkTranslation(lang, key, translation);
      for (const reason of result.refusals)
        refusals.push(`${where} ${id} ${reason}`);
      for (const reason of result.warnings)
        warnings.push(`${where} ${id} ${reason}`);
      if (!result.refusals.length) accepted.set(key, translation);
    }
  }

  const catalogs = loadCatalogs(root, lang);
  const carried = new Set(catalogs.flatMap((c) => Object.keys(c.data)));
  const orphans = [...accepted.keys()].filter(
    (key) => !carried.has(key),
  ).length;
  let replaced = 0;
  const updated = updateCatalogs(catalogs, dry, (key, value) => {
    if (!accepted.has(key)) return undefined;
    const next = accepted.get(key);
    if (value !== "" && value !== next) replaced += 1;
    return next;
  });

  console.log(
    `Import ${lang} : ${responses.length} fichier(s) de réponses, ${accepted.size} texte(s) valide(s).`,
  );
  printUpdates(updated, dry);
  if (!updated.length) console.log("Aucun catalogue à modifier.");
  if (replaced)
    console.log(`${replaced} traduction(s) existante(s) remplacée(s).`);
  if (orphans)
    console.log(
      `${orphans} texte(s) absent(s) de tout catalogue « ${lang} », ignoré(s).`,
    );
  if (warnings.length)
    console.log(
      `Avertissements (${warnings.length}) :\n  ${warnings.join("\n  ")}`,
    );
  if (refusals.length) {
    console.log(`Refus (${refusals.length}) :\n  ${refusals.join("\n  ")}`);
    return 1;
  }
  return 0;
}

/* ------------------------------------------------------------------ prefill */

function runPrefill(root, { lang, dry }) {
  const catalogs = loadCatalogs(root, lang);
  // Chaque paquet prend d'abord le texte de son propre assistant.
  const preferred = (scope) =>
    translations([
      ...catalogs.filter((c) => c.scope === scope && c.module === "assistant"),
      ...catalogs,
    ]);
  const knownBy = { web: preferred("web"), api: preferred("api") };
  const conflicts = new Map();
  for (const { scope, relative, data } of catalogs) {
    const known = knownBy[scope];
    for (const [key, value] of Object.entries(data)) {
      if (typeof value !== "string" || value === "" || value === known.get(key))
        continue;
      if (!conflicts.has(key)) conflicts.set(key, []);
      conflicts
        .get(key)
        .push(
          `${relative} = ${JSON.stringify(value)} (retenu ${JSON.stringify(known.get(key))})`,
        );
    }
  }
  const updated = updateCatalogs(catalogs, dry, (key, value, { scope }) =>
    value === "" ? knownBy[scope].get(key) : undefined,
  );

  const total = updated.reduce((sum, u) => sum + u.count, 0);
  console.log(`Prefill ${lang} : ${total} entrée(s) remplie(s).`);
  printUpdates(updated, dry);
  if (conflicts.size) {
    console.log(
      `Conflits (${conflicts.size}), valeurs existantes conservées :`,
    );
    for (const [key, others] of conflicts) {
      console.log(`  ${JSON.stringify(key)} : écarté ${others.join(", ")}`);
    }
  }
  return 0;
}

/* ------------------------------------------------------------------- status */

// Arrondi vers le bas : 100 % n'est affiche que si tout est traduit.
const percent = (done, total) =>
  total ? `${Math.floor((done * 1000) / total) / 10} %` : "n/a";

function runStatus(root, { lang }) {
  for (const current of lang ? [lang] : STATUS_LANGS) {
    const catalogs = loadCatalogs(root, current);
    let done = 0;
    let total = 0;
    const lines = catalogs.map(({ relative, data }) => {
      const values = Object.values(data);
      const translated = values.filter((v) => v !== "").length;
      done += translated;
      total += values.length;
      return `  ${relative} : ${translated} / ${values.length} (${percent(translated, values.length)})`;
    });
    const { missing, fillable } = pending(catalogs);
    console.log(`${current} : ${done} / ${total} (${percent(done, total)})`);
    for (const line of lines) console.log(line);
    if (!catalogs.length) console.log("  aucun catalogue");
    console.log(
      `  textes français uniques restant à traduire : ${missing.size}`,
    );
    if (fillable.size)
      console.log(`  textes remplissables par prefill : ${fillable.size}`);
  }
  return 0;
}

/* --------------------------------------------------------------------- main */

function main(argv) {
  const [command, ...rest] = argv;
  if (!has(OPTIONS, command ?? "")) {
    throw new UsageError(
      "Commande attendue : export, import, prefill ou status.",
    );
  }
  const options = {};
  for (const arg of rest) {
    const match = /^--([a-z]+)(?:=([\s\S]*))?$/.exec(arg);
    const name = match?.[1];
    if (
      !name ||
      !OPTIONS[command].includes(name) ||
      (name === "dry") !== (match[2] === undefined)
    ) {
      throw new UsageError(
        `Option inconnue ou mal écrite pour « ${command} » : ${arg}`,
      );
    }
    options[name] = name === "dry" ? true : match[2];
  }
  const root = path.resolve(
    options.root ||
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".."),
  );
  if (!fs.existsSync(root))
    throw new UsageError(`Racine introuvable : ${root}`);

  const allowed = command === "status" ? STATUS_LANGS : WRITABLE_LANGS;
  if (
    (command !== "status" || options.lang !== undefined) &&
    !allowed.includes(options.lang)
  ) {
    throw new UsageError(`--lang attend : ${allowed.join(", ")}.`);
  }
  const commands = {
    export: runExport,
    import: runImport,
    prefill: runPrefill,
    status: runStatus,
  };
  return commands[command](root, options);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
