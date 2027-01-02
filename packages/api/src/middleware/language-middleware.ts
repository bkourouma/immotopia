import { Request, Response, NextFunction } from 'express';
import {
  DEFAULT_LANGUAGE,
  Language,
  negotiateAssistantLanguage,
  negotiateLanguage,
  runWithAssistantLanguage,
  runWithLanguage
} from '../i18n';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Langue resolue pour cette requete. Toujours renseignee. */
      language?: Language;
    }
  }
}

/**
 * Garde provisoire des PDF pour `zh` et `wo`.
 *
 * Les PDF dessines avec pdf-lib et les polices standard (WinAnsi) ne savent
 * ecrire ni le chinois ni « ŋ » : les requetes qui produisent un PDF sont donc
 * executees en francais pour ces deux langues. Le lot des documents (polices
 * Unicode) doit RETIRER cette garde. Toute nouvelle route qui genere un PDF
 * doit etre ajoutee ici tant qu'elle existe. Les exports de l'assistant
 * (`lib/ai/artifact-pdf`) embarquent leurs polices et ne sont pas concernes.
 */
const PDF_UNSUPPORTED_LANGUAGES: ReadonlySet<Language> = new Set(['zh', 'wo']);

interface PdfRoute {
  path: RegExp;
  /** Route partagee avec d'autres formats ou methodes : vrai si un PDF est produit. */
  when?: (req: Request) => boolean;
}

const PDF_ROUTES: PdfRoute[] = [
  // Finance et stock : releve de compte, bon de caisse, proces-verbal de comptage, bons.
  { path: /^\/api\/tenants\/[^/]+\/finance\/.+\.pdf\/?$/i },
  { path: /^\/api\/tenants\/[^/]+\/finance\/stock\/slips\/[^/]+\/pdf\/?$/i },
  // Factures de la plateforme (agence et super-admin).
  { path: /^\/api\/(admin\/)?tenants\/[^/]+\/(platform-invoices|subscription\/invoices)\/[^/]+\/pdf\/?$/i },
  // Autorisations de prelevement (location et copropriete).
  { path: /^\/api\/tenants\/[^/]+\/.+\/(mandates|mandats)\/[^/]+\/(authorization|autorisation)-pdf\/?$/i },
  // Syndic : avis d'appel, releve, quittances, envoi des avis par e-mail (piece jointe).
  {
    path: /^\/api\/tenants\/[^/]+\/syndics\/[^/]+\/(charges\/[^/]+\/avis|lots\/[^/]+\/compte\/releve|quittances\/impression|quittances\/[^/]+\/fichier|programmations\/[^/]+\/executer|programmations\/[^/]+\/executions\/[^/]+\/renvoyer-avis)\/?$/i
  },
  {
    path: /^\/api\/portal\/copropriete\/(appels\/[^/]+\/avis|quittances\/[^/]+\/fichier|lots\/[^/]+\/releve)\/?$/i
  },
  // Rapports du portail proprietaire (le format est dans le corps).
  {
    path: /^\/api\/portal\/owner\/reports\/(revenue|occupancy)\/?$/i,
    when: req => req.body?.format === 'pdf'
  },
  // Exports du patrimoine (PDF ou Excel).
  {
    path: /^\/api\/tenants\/[^/]+\/(patrimoine\/(net-worth\/)?export|properties\/[^/]+\/patrimoine\/export)\/?$/i,
    when: req => req.query?.format === 'pdf'
  },
  // Demande de signature : le PDF a signer est genere a la creation.
  { path: /^\/api\/signatures\/?$/i, when: req => req.method === 'POST' }
];

function producesPdf(req: Request): boolean {
  return PDF_ROUTES.some(route => route.path.test(req.path) && (route.when?.(req) ?? true));
}

/**
 * Resout la langue de la requete, puis execute la suite de la chaine dans son
 * contexte (`runWithLanguage`), pour que `t()` la retrouve sans qu'aucun
 * service n'ait a la transporter.
 *
 * La langue vient de l'en-tete **`Accept-Language`**, et de lui seul.
 *
 * On pourrait croire qu'il faut lire `preferredLanguage` en base pour honorer
 * le choix de l'utilisateur. Ce n'est pas necessaire : le navigateur *connait*
 * deja ce choix — c'est lui qui l'affiche — et `utils/api-client` pose
 * l'en-tete sur chaque appel. Aller le relire ajouterait une requete SQL a
 * chaque appel d'API pour retrouver une information que l'appelant vient de
 * nous donner. La colonne sert a ce que le navigateur ne peut pas faire :
 * ecrire un e-mail dans la bonne langue quand personne n'est connecte
 * (`jobs/`, relances, notifications).
 *
 * A poser AVANT les routes : l'authentification est montee routeur par routeur
 * (`router.use(authenticate)`), et un middleware global place apres n'existe
 * pas.
 */
export function resolveLanguage(req: Request, res: Response, next: NextFunction): void {
  const negotiated = negotiateLanguage(req.headers['accept-language']) ?? DEFAULT_LANGUAGE;
  const language = PDF_UNSUPPORTED_LANGUAGES.has(negotiated) && producesPdf(req) ? DEFAULT_LANGUAGE : negotiated;

  req.language = language;
  res.setHeader('Content-Language', language);

  runWithLanguage(language, () => next());
}

export function resolveAssistantLanguage(req: Request, res: Response, next: NextFunction): void {
  const language = negotiateAssistantLanguage(req.headers['accept-language']);
  if (!language) return next();
  res.setHeader('Content-Language', language);
  runWithAssistantLanguage(language, next);
}
