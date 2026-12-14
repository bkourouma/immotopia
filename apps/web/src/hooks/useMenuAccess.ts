import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { MORE_TAB_HREF } from '../navigation/model';
import type { NavGroup, PersonaNav } from '../navigation/model';
import {
  defaultMenuEnabled,
  isMenuKeyDisabled,
  isMenuKeyExplicitlyEnabled,
  menuKeyFor,
  requirementsFor
} from '../navigation/menu-catalog';
import type { PersonaId } from '../navigation/model';
import { getMyMenuAccess } from '../services/role-menu-service';
import type { MyMenuAccess } from '../services/role-menu-service';
import { getMenuEntitlements } from '../services/entitlements-service';
import { applyFeatureAccess, applyOwnAssetsOnly, featureAccessFromModules } from '../navigation/feature-access';
import type { FeatureAccessMap } from '../navigation/feature-access';
import AuthContext from '../context/AuthContext';
import type { User } from '../types/auth-types';

/**
 * Menus coupés pour la personne connectée, et navigation filtrée.
 *
 * L'écran « Rôles et permissions » ne serait qu'une déclaration d'intention si
 * la coquille n'en tenait pas compte. Ce hook fait le lien : il demande au
 * serveur les clés de menu coupées, puis élague l'arbre du persona.
 *
 * En plus des clés coupées, le serveur renvoie les permissions de la personne :
 * une entrée dont le catalogue exige une permission qu'elle n'a pas est masquée
 * (l'API lui répondrait 403). Les administrateurs d'agence ne sont pas filtrés.
 * **Le choix de l'agence prime** : ce filtre ne s'applique qu'aux entrées SANS
 * décision explicite ; une entrée que l'agence a ouverte dans « Rôles et menus »
 * (`enabled`, clés `enabledMenuKeys`) reste visible même sans la permission.
 *
 * `permissions === null` veut dire « aucune restriction », et seulement cela,
 * une fois `ready` vrai : avant, la valeur n'a pas de sens et un consommateur
 * doit attendre `ready`.
 * Deux règles en découlent :
 *
 *   - **Tant que la réponse de CETTE agence n'est pas arrivée, `ready` est
 *     faux.** L'état est dérivé de l'agence et de la tentative pour lesquelles
 *     la lecture a été faite : dès le premier rendu après un changement
 *     d'agence, les droits de la précédente ne sont plus exposés, et une
 *     réponse tardive de celle-ci n'est jamais appliquée. La coquille ne montre
 *     alors aucune entrée au collaborateur (refus par défaut).
 *   - **Un échec de lecture ne devient « sans restriction » que si la session
 *     l'établit.** Même règle que le serveur : hors agence, super-admin, ou
 *     administrateur de CETTE agence. Pour tout autre cas (collaborateur,
 *     session inconnue), `failed` est vrai et `permissions` est un ensemble
 *     VIDE : les entrées soumises à un droit disparaissent plutôt que de
 *     s'afficher pour tout le monde. `retry` relance toutes les lectures en
 *     échec, et la coquille affiche un bandeau « Réessayer ».
 */
export interface MyMenuAccessState {
  /** Clés de menu coupées par un administrateur pour ce compte. */
  disabled: Set<string>;
  /** Clés de menu ouvertes explicitement par l'agence : dispensées du filtre par permission. */
  enabled: Set<string>;
  /**
   * `null` = AUCUNE restriction, et seulement cela, une fois `ready` vrai (établi par
   * le serveur, ou par la session quand la lecture échoue). Avant `ready`, la valeur
   * n'a pas de sens : un consommateur doit attendre `ready`.
   */
  permissions: Set<string> | null;
  /** Vrai une fois la lecture de CETTE agence terminée (réussie ou échouée) ; faux dès que `tenantId` change ou qu'une relance part. */
  ready: boolean;
  /**
   * Vrai quand la lecture a échoué ET que la session n'établit pas l'absence de
   * restriction. Alors `permissions` est un ensemble VIDE (refus par défaut),
   * `disabled` et `enabled` sont vides. Invariant : failed ⇒ ready && permissions !== null.
   */
  failed: boolean;
  /** Relance TOUTES les lectures en échec, toutes instances du hook confondues. Référence stable. */
  retry: () => void;
}

const NO_DECISION: ReadonlySet<string> = new Set();

const EMPTY_DISABLED = new Set<string>();
const EMPTY_ENABLED = new Set<string>();
const EMPTY_PERMISSIONS = new Set<string>();

/** Instances en échec exposé : `retry` les relance, le bandeau de la coquille les écoute. */
interface FailedRead {
  reload: () => void;
}
const failedReads = new Set<FailedRead>();
const failureListeners = new Set<() => void>();

function notifyFailureListeners() {
  failureListeners.forEach(listener => listener());
}

function registerFailedRead(entry: FailedRead): () => void {
  failedReads.add(entry);
  notifyFailureListeners();
  return () => {
    failedReads.delete(entry);
    notifyFailureListeners();
  };
}

function retryFailedReads() {
  Array.from(failedReads).forEach(entry => entry.reload());
}

function subscribeToFailures(listener: () => void): () => void {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
}

const hasFailedReads = () => failedReads.size > 0;

const PENDING: MyMenuAccessState = {
  disabled: EMPTY_DISABLED,
  enabled: EMPTY_ENABLED,
  permissions: null,
  ready: false,
  failed: false,
  retry: retryFailedReads
};
const UNRESTRICTED: MyMenuAccessState = { ...PENDING, ready: true };
const DENIED: MyMenuAccessState = { ...UNRESTRICTED, permissions: EMPTY_PERMISSIONS, failed: true };

/** Lecture terminée pour une agence et une tentative données ; `access` nul = échec. */
interface MenuAccessRead {
  tenantId: string | null;
  attempt: number;
  access: MyMenuAccess | null;
}

/**
 * La session établit-elle l'absence de restriction ? Même règle que le serveur
 * (`getMenuPermissionKeysForUser`) : hors agence, super-admin, ou administrateur
 * de cette agence.
 */
function sessionHasNoRestriction(user: User | null | undefined, tenantId: string | null): boolean {
  if (!tenantId) return true;
  if (user?.globalRole === 'SUPER_ADMIN') return true;
  return Boolean(
    user?.memberships?.some(
      m => m.tenantId === tenantId && m.roleKeys?.some(k => k === 'TENANT_ADMIN' || k === 'PLATFORM_SUPER_ADMIN')
    )
  );
}

function stateFromRead(access: MyMenuAccess): MyMenuAccessState {
  return {
    disabled: new Set(access.disabledMenuKeys),
    enabled: new Set(access.enabledMenuKeys),
    permissions: access.permissionKeys ? new Set(access.permissionKeys) : null,
    ready: true,
    failed: false,
    retry: retryFailedReads
  };
}

export function useMyMenuAccess(tenantId?: string | null): MyMenuAccessState {
  const tid = tenantId ?? null;
  // Pas `useAuth()` : il lève hors fournisseur, et des écrans sont montés sans.
  const user = useContext(AuthContext)?.user;
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<MenuAccessRead | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Oublie une lecture qui n'est plus celle de l'agence et de la tentative en
    // cours : sans cela, un retour vers une agence déjà lue (T1 → T2 → T1 avant
    // la réponse de T2) la ferait redevenir « courante » pendant la nouvelle lecture.
    setRead(prev => (prev && (prev.tenantId !== tid || prev.attempt !== attempt) ? null : prev));

    getMyMenuAccess(tenantId)
      .then(access => {
        if (!cancelled) setRead({ tenantId: tid, attempt, access });
      })
      .catch(() => {
        if (!cancelled) setRead({ tenantId: tid, attempt, access: null });
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tid` normalise `tenantId`
  }, [tid, attempt]);

  // Dérivé : une lecture n'est « courante » que pour l'agence et la tentative du rendu.
  const current = read && read.tenantId === tid && read.attempt === attempt ? read : null;
  const unrestricted = sessionHasNoRestriction(user, tid);

  const state = useMemo(() => {
    if (!current) return PENDING;
    if (current.access) return stateFromRead(current.access);
    return unrestricted ? UNRESTRICTED : DENIED;
  }, [current, unrestricted]);

  const failed = state.failed;
  useEffect(() => {
    if (!failed) return undefined;
    return registerFailedRead({ reload: () => setAttempt(n => n + 1) });
  }, [failed, tid]);

  return state;
}

/**
 * Une lecture des droits de menu a-t-elle échoué quelque part (au moins une
 * instance montée de `useMyMenuAccess` en échec exposé) ? C'est ce que la
 * coquille affiche en bandeau : un écran peut échouer à lire ses droits alors
 * que la coquille a réussi plus tôt. `retry` relance toutes les lectures en échec.
 */
export function useMenuAccessReadFailure(): { failed: boolean; retry: () => void } {
  const failed = useSyncExternalStore(subscribeToFailures, hasFailedReads, hasFailedReads);
  return useMemo(() => ({ failed, retry: retryFailedReads }), [failed]);
}

/**
 * Une entrée de navigation est-elle ouverte à la personne connectée ? Même source que
 * la coquille (`useMyMenuAccess` + `MENU_REQUIREMENTS`), mais sur les permissions
 * SEULES : une entrée ouverte explicitement dans « Rôles et menus » reste visible dans le
 * menu, alors que l'API répond 403 sans la permission. Un écran protégé s'en sert pour
 * afficher « Accès réservé » plutôt que des erreurs 403. `allowed` vaut `true` sans
 * restriction connue (administrateur d'agence, super-admin) et `false` pour une entrée
 * soumise à un droit quand la lecture a échoué (`failed`) chez un collaborateur ;
 * attendre `ready` avant d'appeler une route protégée.
 */
export function useMenuEntryAccess(
  tenantId: string | null | undefined,
  navKey: string
): { ready: boolean; allowed: boolean; failed: boolean; retry: () => void } {
  const { permissions, ready, failed, retry } = useMyMenuAccess(tenantId);
  return { ready, allowed: defaultMenuEnabled(requirementsFor(navKey), permissions), failed, retry };
}

/**
 * Accès aux fonctionnalités d'abonnement de l'agence (vague 2 des
 * abonnements), ou `null` quand le menu ne doit pas en tenir compte.
 *
 * Un échec réseau ne restreint pas ; avant la réponse, la coquille ne montre
 * que le socle (`useFeatureAccessState`, BUG-010). En plus :
 *
 *   - le menu ne suit l'abonnement que si le serveur l'applique
 *     (`SUBSCRIPTION_ENFORCEMENT=enforce`). En `warn`, l'API laisse tout
 *     passer : masquer une entrée qui fonctionne serait mentir ;
 *   - `enabled` à faux (super-admin, portails) : aucun appel.
 *
 * Import statique : ce hook ne vit que dans la coquille, chunk paresseux ; un
 * `import()` de plus alourdirait la table de préchargement du chunk d'entrée.
 */
export function useFeatureAccess(tenantId: string | null | undefined, enabled: boolean): FeatureAccessMap | null {
  return useFeatureAccessState(tenantId, enabled).access;
}

/** Droits du socle seul : ce que le menu montre pendant la lecture des droits. */
export const CORE_ONLY_ACCESS: FeatureAccessMap = {
  CORE: 'FULL',
  CRM: 'NONE',
  SALES: 'NONE',
  RENTAL: 'NONE',
  PATRIMOINE: 'NONE',
  SYNDIC: 'NONE',
  CONSTRUCTION: 'NONE'
};

/**
 * Comme `useFeatureAccess`, avec l'état de lecture. `loading` est vrai tant
 * que la réponse de CETTE agence n'est pas arrivée : le menu ne montre alors
 * que le socle (jamais d'entrée d'un module peut-être non souscrit, BUG-010),
 * alors que la garde de route, elle, n'attend que `access` (jamais de refus
 * prononcé sur des droits inconnus). Un échec de lecture met fin à
 * `loading` avec `access` nul : rien n'est restreint.
 */
export function useFeatureAccessState(
  tenantId: string | null | undefined,
  enabled: boolean
): { access: FeatureAccessMap | null; loading: boolean } {
  const [result, setResult] = useState<{ tenantId: string; access: FeatureAccessMap | null } | null>(null);

  useEffect(() => {
    if (!enabled || !tenantId) return;
    let cancelled = false;

    getMenuEntitlements(tenantId)
      .then(entitlements => {
        if (cancelled) return;
        setResult({
          tenantId,
          access: entitlements?.enforcement === 'enforce' ? featureAccessFromModules(entitlements.moduleAccess) : null
        });
      })
      .catch(() => {
        if (!cancelled) setResult({ tenantId, access: null });
      });

    return () => {
      cancelled = true;
    };
  }, [tenantId, enabled]);

  const active = enabled && Boolean(tenantId);
  const current = active && result?.tenantId === tenantId ? result : null;
  return { access: current?.access ?? null, loading: active && !current };
}

/**
 * Barrière « détenu en propre » (pack Patrimoine seul, lot P1) : `true` quand
 * le serveur l'applique (`enforcement === 'enforce'`) et que le seul module
 * pleinement ouvert est MODULE_PATRIMOINE. Mêmes garde-fous que
 * `useFeatureAccess` : rien n'est masqué avant la réponse, un échec réseau ne
 * restreint pas, et `enabled` à faux évite tout appel.
 */
export function useOwnAssetsOnly(tenantId: string | null | undefined, enabled: boolean): boolean {
  const [ownAssetsOnly, setOwnAssetsOnly] = useState(false);

  useEffect(() => {
    setOwnAssetsOnly(false);
    if (!enabled || !tenantId) return;
    let cancelled = false;

    getMenuEntitlements(tenantId)
      .then(entitlements => {
        if (!cancelled)
          setOwnAssetsOnly(entitlements?.enforcement === 'enforce' && Boolean(entitlements.ownAssetsOnly));
      })
      .catch(() => {
        if (!cancelled) setOwnAssetsOnly(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tenantId, enabled]);

  return ownAssetsOnly;
}

/**
 * Élague un groupe de navigation.
 *
 * Renvoie `null` quand le groupe entier disparaît — soit qu'il ait été coupé
 * lui-même, soit qu'il n'ait plus aucune sous-entrée alors qu'il en avait. Un
 * accordéon vide est pire qu'une entrée absente : il promet un contenu qui
 * n'existe plus.
 */
function pruneGroup(
  persona: PersonaId,
  group: NavGroup,
  disabled: Set<string>,
  permissions: Set<string> | null,
  enabled: ReadonlySet<string>
): NavGroup | null {
  // Le filtre par permission ne vaut que pour une entrée SANS décision
  // explicite de l'agence : une ouverture dans « Rôles et menus » l'emporte.
  const lacksPermission = (menuKey: string, navKey: string) =>
    permissions !== null &&
    !isMenuKeyExplicitlyEnabled(menuKey, enabled) &&
    !defaultMenuEnabled(requirementsFor(navKey), permissions);

  // `isMenuKeyDisabled` et non `disabled.has` : une entrée issue d'une
  // réorganisation du menu hérite des coupures posées sur ses anciennes clés.
  const groupKey = menuKeyFor(persona, group.key);
  if (isMenuKeyDisabled(groupKey, disabled)) return null;
  if (lacksPermission(groupKey, group.key)) return null;

  if (!group.children || group.children.length === 0) return group;

  const children = group.children.filter(leaf => {
    const leafKey = menuKeyFor(persona, group.key, leaf.key);
    return !isMenuKeyDisabled(leafKey, disabled) && !lacksPermission(leafKey, leaf.key);
  });
  if (children.length === 0) return null;
  if (children.length === group.children.length) return group;

  // La destination du groupe ne doit pas être une feuille masquée.
  const href = group.href && !children.some(c => c.href === group.href) ? children[0].href : group.href;
  return { ...group, href, children };
}

/**
 * Navigation du persona, privée des entrées coupées pour cette personne.
 *
 * Les onglets du bas sont filtrés par destination et non par clé : ce sont des
 * raccourcis vers des entrées de l'arbre, ils portent leurs propres clés
 * (`tab-biens`) qui ne sont pas des menus réglables. « Plus » survit toujours,
 * c'est un déclencheur d'interface, pas une destination.
 */
export function useFilteredNavigation(
  nav: PersonaNav | null,
  disabled: Set<string>,
  featureAccess: FeatureAccessMap | null = null,
  ownAssetsOnly = false,
  permissions: Set<string> | null = null,
  enabled: ReadonlySet<string> = NO_DECISION
): PersonaNav | null {
  return useMemo(() => {
    if (!nav) return null;
    // Le filtrage par permission ne vaut que pour le collaborateur : les portails
    // et le super-admin n'ont pas de permissions d'agence.
    const perms = nav.id === 'collaborateur' ? permissions : null;
    if (disabled.size === 0 && !featureAccess && !ownAssetsOnly && !perms) return nav;

    // Abonnement, puis barrière « détenu en propre », puis rôle : une entrée
    // non comprise disparaît, une entrée réservée à la gestion pour un tiers
    // disparaît pour un compte Patrimoine seul, une entrée d'un module retiré
    // est marquée « Lecture seule » (voir feature-access).
    const tree = nav.tree
      .map(group => (featureAccess ? applyFeatureAccess(group, featureAccess) : group))
      .filter((group): group is NavGroup => group !== null)
      .map(group => applyOwnAssetsOnly(group, ownAssetsOnly))
      .filter((group): group is NavGroup => group !== null)
      .map(group => pruneGroup(nav.id, group, disabled, perms, enabled))
      .filter((group): group is NavGroup => group !== null);

    const remainingHrefs = new Set<string>();
    for (const group of tree) {
      if (group.href) remainingHrefs.add(group.href);
      for (const leaf of group.children ?? []) remainingHrefs.add(leaf.href);
    }

    const tabs = nav.tabs.filter(tab => tab.href === MORE_TAB_HREF || remainingHrefs.has(tab.href));

    return { ...nav, tree, tabs };
  }, [nav, disabled, featureAccess, ownAssetsOnly, permissions, enabled]);
}
