/**
 * La contrainte SQL sur la langue de l'assistant doit couvrir exactement les
 * langues que l'API accepte : une langue ajoutée au code sans migration donne
 * une erreur 500 à l'enregistrement de la préférence.
 */
import { readdirSync, readFileSync, existsSync } from 'fs';
import path from 'path';
import { ASSISTANT_LANGUAGES } from '../../src/i18n';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const DEFINITION =
  /ADD CONSTRAINT "users_assistant_language_check"\s+CHECK \("preferred_assistant_language" IN \(([^)]*)\)\)/g;

it('la dernière définition de users_assistant_language_check couvre ASSISTANT_LANGUAGES', () => {
  const definitions = readdirSync(MIGRATIONS)
    .sort()
    .map(name => path.join(MIGRATIONS, name, 'migration.sql'))
    .filter(file => existsSync(file))
    .flatMap(file => [...readFileSync(file, 'utf8').matchAll(DEFINITION)].map(match => match[1]!));

  const values = [...definitions[definitions.length - 1]!.matchAll(/'([^']+)'/g)].map(match => match[1]);
  expect(values.sort()).toEqual([...ASSISTANT_LANGUAGES].sort());
});
