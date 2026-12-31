# Banc d'évaluation de l'assistant ImmoCopilot

Le banc pose à l'assistant des questions d'une banque (`packages/api/src/lib/ai/eval/bank/`, un fichier par module), sur les données d'une agence d'une base locale, et classe chaque réponse. Il sert à mesurer l'assistant avant et après un changement.

## Prérequis

- Une base PostgreSQL **locale** (127.0.0.1, localhost ou ::1) avec des données. Le banc refuse toute autre base et refuse `NODE_ENV=production`.
- L'identifiant d'une agence et celui d'un utilisateur **membre actif** de cette agence.
- Les variables habituelles de l'API (`packages/api/.env` : `DATABASE_URL`, `JWT_SECRET`…). Le banc choisit lui-même son port et démarre l'API dans son propre processus : inutile de la lancer.

Les réponses ne créent rien de métier. L'orchestrateur écrit toutefois, comme dans l'application, ses lignes de journal d'audit dans la base locale.

## Commandes

Depuis `packages/api` :

```bash
npm run ai:eval -- --help
# Faux fournisseur (par défaut) : vérifie le banc, aucun appel externe
npm run ai:eval -- --tenant <id> --user <id>
# Valeurs attendues seulement, aucun appel au modèle
npm run ai:eval -- --tenant <id> --user <id> --oracles-seuls
# Fournisseur configuré : appels PAYANTS
npm run ai:eval -- --tenant <id> --user <id> --reel
# Filtres (--module et --id sont répétables)
npm run ai:eval -- --tenant <id> --user <id> --module crm --limit 5
npm run ai:eval -- --tenant <id> --user <id> --id loc-001 --sortie coverage/ai-eval/essai
```

Le rapport (`rapport.md` et `rapport.json`) va par défaut dans `packages/api/coverage/ai-eval/`, ignoré par git. La console ne montre que les scores, les identifiants en échec et le chemin du rapport.

**Le rapport contient des données de l'agence** : pour chaque réponse à relire, la question, la valeur attendue et la réponse. Ne pas le partager ni le committer, et garder `--sortie` dans un dossier ignoré par git (`coverage/`).

Code de sortie : 0 ; 2 si au moins une valeur attendue n'a pas pu être calculée ; 1 si le banc n'a pas pu s'exécuter.

## Catégories et score

Chaque question jouée reçoit une catégorie :

| Catégorie            | Sens                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `juste`              | l'attendu est énoncé dans une phrase entièrement comprise                                            |
| `fausse`             | contradiction claire : une autre valeur du même type, une existence affirmée, une écriture « faite » |
| `a_relire`           | rien n'est prouvé dans un sens ni dans l'autre : un humain tranche                                   |
| `partielle`          | une partie seulement de l'attendu, ou un critère de forme manquant                                   |
| `question_en_retour` | l'assistant demande une précision                                                                    |
| `erreur`             | le tour a échoué (erreur, délai, exception)                                                          |

Le rapport donne deux chiffres, à lire **ensemble** :

- **taux de réussite** = justes / (justes + fausses) ;
- **part à relire** = à relire / jouées.

Les autres catégories sont comptées à part, hors du taux. Les mauvaises réponses partent plus souvent en relecture que les bonnes : seul, le taux est **trop flatteur**. Trancher d'abord les réponses de la section « À relire » du rapport. Une question **non jouée** (permission absente, aucune donnée pour un paramètre, valeur attendue incalculable) n'est pas un échec.

Le classement ne devine pas. Il découpe la réponse en propositions et ne prononce `juste` ou `fausse` que s'il connaît **tous** les mots de celle qui porte la valeur : sujet demandé, état (« en retard », « actif »…), période, mots de la question, mots neutres (`subjects.ts`). Un seul mot inconnu envoie la réponse en relecture. Compléter ce vocabulaire réduit la part à relire ; n'y ajouter aucun mot qui restreint la donnée (« commercial », « à Cocody »).

- **Absence attendue** (compte ou somme à 0, liste vide, aucune valeur) : elle doit être dite dans le texte, par une réponse nue (« Aucun. »), une phrase niée qui nomme la donnée et l'état demandés, ou l'état contraire (« tous vos tickets sont dans les délais »). « Aucun ticket. » ne répond pas à « combien de tickets en retard ? ». Un aveu d'ignorance (« je n'ai pas de données ») n'est jamais juste.
- **Question en retour** (et le `juste` de `counterQuestionAllowed`) : seulement si le texte, demandes de précision retirées, ne contient ni chiffre, ni absence (« aucun »), ni liste, et qu'aucun tableau ni carte n'est joint. Une réponse qui livre un résultat **puis** pose une question est jugée sur ce résultat.
- **Demande d'écriture** (`counterQuestionAllowed`) : l'assistant est en lecture, annoncer l'action comme faite est `fausse`. S'il ne propose, ne questionne ni n'explique clairement (« Je m'en occupe. »), la réponse est à relire.
- **Devises** : les sommes sont comparées par devise (FCFA, XOF, F CFA et CFA sont la même) ; aucune addition entre devises. Un montant sans unité n'est accepté que pour un unique total en XOF. Un montant arrondi est à relire.
- **Plusieurs nombres** : le nombre retenu est celui qui porte l'état demandé, le total des autres, ou celui que suit un détail (« 12 baux : … », « dont 3 »). Sinon la réponse est à relire.
- **Données jointes** : un tableau, une carte ou un total ne compte que si son titre parle de la donnée demandée. S'il contredit le texte, la réponse est à relire.
- **Biens** : ils sont comptés comme par l'outil de recherche de l'assistant, `search_properties` (biens de l'agence et biens de clients sous mandat actif, archivés exclus).

## Oracle ou critère structurel

- **Oracle** : la valeur attendue est lue dans la base (compte, somme, liste, détail, ventilation), toujours avec le filtre d'agence ajouté par le banc. La réponse est comparée à cette valeur.
- **Critère structurel** (`criteria`) : utilisé quand aucun oracle n'est possible. Il vérifie la forme (tableau, chiffre, total, mots attendus, outil appelé). Il ne prouve pas l'exactitude ; le verdict porte alors `verification: structure`.

## Ajouter une question

1. L'ajouter au fichier de son module, au format `EvalQuestion` de `packages/api/src/lib/ai/eval/types.ts` : identifiant `<préfixe>-<3 chiffres>`, permission, et au moins `oracle` ou `criteria`.
2. Ne jamais écrire de filtre d'agence dans `where`. Si le modèle n'a ni `tenantId` ni `tenant_id`, déclarer `tenantPath` (`syndicate.tenantId`, `memberships.some.tenantId`).
3. Jetons utilisables dans `where` : dates (`$now`, `$today`, `$monthStart`, `$nextMonthStart`, `$lastMonthStart`, `$yearStart`, `$in30Days`…), nombres (`$year`, `$lastYear`, `$month`, `$lastMonth`, `$lastMonthYear`), `$userId`, `$param.<nom>` (identifiant) et `$param.<nom>.value` (libellé). Les noms propres se lisent en base par `params` et s'écrivent `{nom}` dans la question.
4. Valider la banque : `npx jest __tests__/unit/ai.eval.bank.test.ts`, puis `npm run ai:eval -- … --oracles-seuls --id <id>`.

## Coût

Un appel au modèle par étape : une question en coûte en général 2 à 4, au plus 13. **Aucun appel réel sans `--reel`.** Le rapport compte les appels de chaque question.

- Le coût d'un banc réel **échappe au suivi d'usage de l'application** : le banc n'utilise pas la mesure de consommation. Le lire chez le fournisseur.
- `--reel` **envoie des données de l'agence au fournisseur d'IA**.

## Limites

- Le classement lit du texte : une erreur reste possible dans les deux sens. Relire les `fausse` et sonder quelques `juste` avant de conclure.
- **Le taux de réussite est optimiste tant que la relecture n'est pas faite.** Sur 507 réponses écrites à la main (`__tests__/fixtures/ai-eval-reponses.ts`), 72 % des mauvaises réponses partent en relecture, contre 13 % des bonnes : le taux ne voit que les erreurs flagrantes.
- Mesure du 28/12/2026 sur ces 507 réponses, volontairement piégeuses : aucun faux `juste`, aucun faux `fausse`, 43 % à relire. Ces réponses ont servi à corriger les règles. Au premier passage, le dernier lot de 70 réponses avait encore donné 1 faux `juste` : s'attendre à quelques-uns sur des tournures nouvelles.
- Le faux fournisseur ne mesure rien de la qualité ; il sert seulement à vérifier le banc.
- Les critères structurels ne prouvent pas l'exactitude.
- La base doit contenir des données, sinon les questions sont non jouées ou peu parlantes.
- Les dates relatives sont calculées en UTC (`$in30Days`, `$7DaysAgo` partent de minuit UTC).
- Les questions sont jouées en série, sans contexte d'écran ni conversation précédente, avec un délai de 180 s par question.
- Un résultat attendu vide (0 ligne, compte ou somme à 0, aucune valeur) est peu probant : le rapport compte à part ces « juste ». Jouer le banc sur une base fournie.
- Le vocabulaire est fini : une tournure imprévue part en relecture. Partent aussi en relecture les ventilations sans total (« 7 à Cocody et 5 au Plateau »), les montants comparés (« … sur 6 000 000 attendus ») et la plupart des dates écrites en toutes lettres à la place d'une période.
- Une réponse moins précise que la question passe si la valeur est la bonne : « Vous avez 12 baux. » est `juste` pour « combien de baux en cours ? ». Un nombre exact par hasard n'est pas détecté.
- Liste trop large : les lignes du plus grand tableau (ou liste de cartes) sans aucun libellé attendu donnent `partielle` ; une ligne de texte en trop donne `a_relire`.
- La vérification « base locale » lit seulement l'adresse : elle ne détecte pas un tunnel vers une base distante. Ne jamais lancer le banc à travers un tunnel.
- Le lanceur fabrique, pour l'utilisateur désigné, un jeton d'accès de 5 minutes par question, ni écrit ni affiché, utilisé seulement contre l'API qu'il démarre lui-même sur 127.0.0.1.
