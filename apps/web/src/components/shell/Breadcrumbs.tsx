import React, { useContext, useMemo } from 'react';
import { Breadcrumb, Button } from 'antd';
import { LeftOutlined } from '@ant-design/icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { isIdSegment, labelForSegment } from '../../navigation/route-labels';
import { TENANT_PORTAL_SEGMENTS } from '../../navigation/resolve';
import { t } from '../../i18n/t';
import { LanguageContext } from '../../i18n/LanguageProvider';

/**
 * `<Breadcrumbs>` — dérivé du routeur (REFONTE_UI_UX.md §4.3).
 *
 * Le dépôt n'en avait aucun, pour une profondeur qui atteint cinq segments
 * (`/tenant/:tenantId/syndics/:syndicId/lots/:lotId/compte`).
 *
 * Deux règles du §4.3 sont appliquées ici :
 *   - les libellés viennent de la même table que le menu, jamais du composant
 *     d'écran ;
 *   - **sous 992 px, pas de fil complet** : la profondeur ne tient pas sur
 *     375 px. Il est réduit à une flèche « ‹ Retour à … » vers le parent
 *     immédiat, qui est aussi le geste attendu sur mobile.
 *
 * Les segments d'identifiant (UUID, entier) sont absorbés par le segment qui
 * les précède : « Baux › BAIL-2026-0184 » n'apporte rien de plus que « Baux »
 * tant que le titre de l'écran porte déjà la référence.
 */

export interface Crumb {
  label: string;
  to?: string;
}

/**
 * Racines de section qui n'ont pas de page à elles : le lien du fil d'Ariane
 * mène alors à l'écran d'ouverture de la section.
 *
 * `/admin` n'est routé nulle part (l'administration de la plateforme ne
 * commence qu'à `/admin/tenants`, `/admin/statistics`…) : le lien
 * « Administration » ouvrait « Cette page n'existe pas » (HTTP-404 · /admin).
 * La liste des agences est l'entrée du menu « Administration » (voir
 * `navigation/model.tsx`).
 */
const SECTION_ROOT_TARGETS: Record<string, string> = {
  '/admin': '/admin/tenants'
};

/**
 * Même défaut côté agence, chemin relatif à `/tenant/:tenantId` : ces
 * segments intermédiaires ne sont pas routés (voir `App.tsx`), et le lien
 * « Gestion locative » d'une fiche de bail ouvrait « Cette page n'existe pas »
 * (HTTP-404 · /tenant/<id>/rental).
 *
 *   - une chaîne : l'écran d'ouverture de la section, celui du menu ;
 *   - `null` : pas d'écran naturel (section éclatée dans le menu, liste
 *     portée par un onglet du parent) — le libellé reste, sans lien.
 *
 * Les identifiants sont notés `:id`. Le test `breadcrumbs-routes.test.ts`
 * confronte chaque lien du fil aux routes déclarées dans `App.tsx`.
 */
const TENANT_SECTION_TARGETS: Record<string, string | null> = {
  '/rental': '/rental/leases',
  '/crm': '/crm/dashboard',
  '/communication': '/communication/email-notifications',
  '/newsletter': '/newsletter/campaigns',
  '/documents': '/documents/templates',
  '/admin': null,
  '/finance': null,
  '/finance/comptes': null,
  '/admin/maintenance': null,
  '/properties/visits': null,
  '/sales/agreements': null,
  '/syndics/:id/prelevements/remises': null
};

/**
 * Écrans de premier niveau (groupe-feuille du menu) dont le fil, réduit à un
 * seul élément, reste affiché sur ordinateur. Les autres écrans de premier
 * niveau (`/properties`…) n'en ont pas : le titre suffit.
 */
const SINGLE_LEVEL_CRUMB_SEGMENTS: ReadonlySet<string> = new Set(['demarrage']);

/** Cible du lien d'un segment intermédiaire, `undefined` s'il n'en a pas. */
function crumbTarget(acc: string): string | undefined {
  if (SECTION_ROOT_TARGETS[acc]) return SECTION_ROOT_TARGETS[acc];
  const match = /^(\/tenant\/[^/]+)(\/.*)$/.exec(acc);
  if (!match || !isIdSegment(match[1].slice('/tenant/'.length))) return acc;
  const [, prefix, rest] = match;
  const pattern = rest
    .split('/')
    .map(s => (isIdSegment(s) ? ':id' : s))
    .join('/');
  if (!(pattern in TENANT_SECTION_TARGETS)) return acc;
  const target = TENANT_SECTION_TARGETS[pattern];
  return target === null ? undefined : `${prefix}${target}`;
}

/** Découpe un chemin en fil d'Ariane, en absorbant les identifiants. */
export function buildCrumbs(pathname: string): Crumb[] {
  const segments = pathname.split('/').filter(Boolean);
  const crumbs: Crumb[] = [];
  let acc = '';

  segments.forEach((segment, index) => {
    acc += `/${segment}`;
    const isLast = index === segments.length - 1;

    // Le segment `tenant` recouvre deux espaces disjoints, et une table plate
    // segment -> libellé est structurellement incapable de les distinguer :
    //   /tenant/<uuid>/properties  -> préfixe d'agence, invisible pour l'usager
    //   /tenant/lease              -> racine du portail LOCATAIRE
    // Sans ce traitement, un locataire lit « Agence › Mon bail » — précisément
    // le mot que le §4.3 s'emploie à ne jamais lui montrer.
    if (segment === 'tenant') {
      const next = segments[index + 1];
      // Liste fermee plutot qu'heuristique sur la forme de l'identifiant :
      // voir TENANT_PORTAL_SEGMENTS.
      const isPortal = next === undefined || (TENANT_PORTAL_SEGMENTS as readonly string[]).includes(next);
      if (!isPortal) return;
      crumbs.push({ label: t('Accueil'), to: isLast ? undefined : '/tenant' });
      return;
    }

    // Même collision, moins grave : `admin` désigne l'administration de la
    // plateforme (/admin/tenants) ou un préfixe technique côté agence
    // (/tenant/<id>/admin/maintenance/...). Dans le second cas il n'apporte
    // rien et ne doit pas apparaître.
    if (segment === 'admin' && segments[index + 1] === 'maintenance') return;

    // Abonnement et factures de la plateforme : « Mon compte › Abonnement » (le menu les range sous « Mon compte »),
    // et non « Paramètres › … » ; « facturation » désigne ailleurs la facturation du mois (finance).
    const next = segments[index + 1];
    if (segment === 'settings' && (next === 'abonnement' || next === 'facturation')) {
      crumbs.push({ label: t('Mon compte'), to: `${acc}/abonnement` });
      return;
    }
    if (segment === 'facturation' && segments[index - 1] === 'settings') {
      crumbs.push({ label: t('Facturation'), to: isLast ? undefined : crumbTarget(acc) });
      return;
    }

    if (isIdSegment(segment)) return;

    // Assistant du générateur de documents : `/document-generator/new/:typeKey`.
    //   - `new` n'est pas routé seul (`/document-generator/new` n'existe pas) : crumb de page, sans lien ;
    //   - la clé de type (`lease-habitation`) n'est pas un identifiant reconnu par `isIdSegment`,
    //     mais n'apporte rien au fil : elle est absorbée, comme un identifiant.
    if (segment === 'new' && segments[index - 1] === 'document-generator') {
      crumbs.push({ label: labelForSegment(segment, segments[index - 1]), to: undefined });
      return;
    }
    if (segments[index - 1] === 'new' && segments[index - 2] === 'document-generator') return;

    // « commissions » désigne déjà les commissions des agents
    // (`/finance/commissions`, lot 2) : sous `/sales`, c'est le lot 9 des
    // commissions de vente, un libellé différent pour le même segment.
    if (segment === 'commissions' && segments[index - 1] === 'sales') {
      crumbs.push({ label: t('Commissions de vente'), to: isLast ? undefined : crumbTarget(acc) });
      return;
    }

    crumbs.push({
      label: labelForSegment(segment, segments[index - 1]),
      to: isLast ? undefined : crumbTarget(acc)
    });
  });

  return crumbs;
}

export const Breadcrumbs: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isDesktop } = useBreakpoint();

  // Contexte facultatif (tests sans provider) : la langue ne sert qu'à
  // recalculer les libellés quand elle change.
  const language = useContext(LanguageContext)?.language;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const crumbs = useMemo(() => buildCrumbs(location.pathname), [location.pathname, language]);

  // Un seul niveau : le titre de l'écran suffit, le fil n'apprend rien —
  // sauf pour les écrans de premier niveau qui demandent explicitement un fil.
  const lastSegment = location.pathname.split('/').filter(Boolean).pop() ?? '';
  const keepSingle = crumbs.length === 1 && SINGLE_LEVEL_CRUMB_SEGMENTS.has(lastSegment);
  if (crumbs.length < 2 && !keepSingle) return null;

  if (!isDesktop) {
    // Un fil à un seul élément n'a pas de parent vers lequel revenir.
    if (crumbs.length < 2) return null;
    const parent = crumbs[crumbs.length - 2];
    return (
      <Button
        type="text"
        size="small"
        icon={<LeftOutlined />}
        onClick={() => (parent.to ? navigate(parent.to) : navigate(-1))}
        style={{ paddingInline: 0, minHeight: 44, maxWidth: '100%', color: 'var(--text-secondary)' }}
      >
        {t('Retour à {{label}}', { label: parent.label })}
      </Button>
    );
  }

  return (
    <nav aria-label={t("Fil d'Ariane")}>
      <Breadcrumb
        items={crumbs.map(c => ({
          title: c.to ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>
        }))}
      />
    </nav>
  );
};
