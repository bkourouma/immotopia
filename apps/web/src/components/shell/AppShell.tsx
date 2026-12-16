import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { App as AntApp, Button, Drawer, Layout } from 'antd';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import {
  CORE_ONLY_ACCESS,
  useFeatureAccessState,
  useFilteredNavigation,
  useMenuAccessReadFailure,
  useMyMenuAccess,
  useOwnAssetsOnly
} from '../../hooks/useMenuAccess';
import { useScrollRestoration } from '../../hooks/useScrollRestoration';
import { actionForPath } from '../../navigation/actions';
import { MORE_TAB_HREF, getNavigation } from '../../navigation/model';
import type { PersonaNav } from '../../navigation/model';
import { featureForAgencyPath, isAgencyPathNotIncluded } from '../../navigation/route-features';
import { particulierNavigation } from '../../navigation/particulier';
import { useTenantType } from '../../hooks/useTenantType';
import { useCopilotStatus } from '../../hooks/useCopilotStatus';
import { withAssistantMenu, withOwnerPatrimoineMenu } from '../../navigation/owner-patrimoine-menu';
import {
  contextFromPath,
  isSyndicIdSegment,
  lastSyndicKey,
  portalRedirect,
  resolvePersona
} from '../../navigation/resolve';
import type { NavContext } from '../../navigation/resolve';
import { ownerPortalPatrimoineService } from '../../services/owner-portal-patrimoine-service';
import { HelpProvider } from '../../help/components/HelpProvider';
import { AccountNotLinked } from '../primitives/AccountNotLinked';
import { ModuleNotIncluded } from '../primitives/ModuleNotIncluded';
import { SkeletonDetail } from '../primitives/Skeleton';
import { AppHeader } from './AppHeader';
import { AppNavigation } from './AppNavigation';
import { BottomTabBar } from './BottomTabBar';
import { ShellHeaderSlotContext } from './shell-header-slot';
import { UserMenu } from './UserMenu';
import { TenantSuspendedBanner } from '../TenantSuspendedBanner';
import { MenuAccessErrorBanner } from './MenuAccessErrorBanner';
import { t } from '../../i18n/t';
import { useLanguage } from '../../i18n/useLanguage';
import apiClient from '../../utils/api-client';
import { installSubscriptionDenialInterceptor } from '../../utils/subscription-denial-notice';

// Assistant ImmoCopilot : chargé à part, hors du bundle d'entrée.
const CopilotRoot = lazy(() => import('../copilot/CopilotRoot'));
// Cloche de notifications et icône Messagerie : chargées à part, hors du bundle d'entrée.
const HeaderActions = lazy(() => import('../notifications/HeaderActions'));

/**
 * `<AppShell>` — coquille unique, montée AU NIVEAU ROUTE (REFONTE_UI_UX.md §4.1).
 *
 * `DashboardLayout` n'était pas un layout de route : il était importé et rendu
 * par **81 pages**, à l'intérieur de chaque `<ProtectedRoute>`. Trois
 * conséquences, toutes corrigées ici :
 *
 *   - la coquille entière était **démontée et remontée à chaque navigation** :
 *     le menu se refermait, l'état des accordéons était recalculé, la position
 *     de défilement perdue. Avec `<Outlet/>`, elle persiste ;
 *   - une barre d'onglets basse, un fil d'Ariane dérivé du routeur ou une
 *     transition entre écrans étaient impossibles ;
 *   - le code de coquille existait en trois exemplaires quasi identiques —
 *     `dashboard-layout` + `sidebar`, `TenantPortal/Layout`,
 *     `OwnerPortal/Layout` — soit environ 700 lignes dupliquées.
 *
 * La navigation est choisie par le **persona** résolu depuis `AuthContext`, pas
 * par l'arborescence de fichiers : c'est la même coquille pour le collaborateur,
 * le propriétaire et le locataire.
 *
 * Trois paliers, alignés sur le §3.4 :
 *   - **≥ 992 px** : sidebar fixe de 256 px, pas de barre d'onglets ;
 *   - **768-991 px** : rail de 72 px en icônes, plus le drawer au tap ;
 *   - **< 768 px** : barre d'onglets basse, drawer derrière « Plus ».
 */
export const AppShell: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, tenantMembership, tenantClient, isLoadingMembership } = useAuth();
  const { isDesktop, isTablet } = useBreakpoint();
  const { rtl } = useLanguage();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerOnlyMore, setDrawerOnlyMore] = useState(false);

  // La coquille est le seul endroit d'où la position de défilement se gère :
  // elle survit aux changements d'écran depuis le Lot 1, les écrans non.
  useScrollRestoration();

  const persona = useMemo(
    () =>
      resolvePersona({
        globalRole: user?.globalRole,
        hasTenantMembership: Boolean(tenantMembership),
        clientType: tenantClient?.clientType,
        isLoadingMembership
      }),
    [user?.globalRole, tenantMembership, tenantClient?.clientType, isLoadingMembership]
  );

  /**
   * Contexte de résolution des `href`. L'agence vient de l'URL quand elle s'y
   * trouve, sinon de l'appartenance ; la copropriété vient de l'URL, sinon de
   * la dernière consultée — c'est ce qui rend le groupe Syndic contextuel.
   */
  const navContext: NavContext = useMemo(() => {
    const fromPath = contextFromPath(location.pathname);
    const tenantId = fromPath.tenantId ?? tenantMembership?.tenantId ?? null;
    let syndicId = fromPath.syndicId ?? null;
    if (!syndicId && tenantId) {
      try {
        syndicId = localStorage.getItem(lastSyndicKey(tenantId));
      } catch {
        // Navigation privée ou stockage refusé : le groupe Syndic se replie
        // sur la liste, ce qui reste utilisable.
        syndicId = null;
      }
      // Une valeur mémorisée par une version antérieure peut être un segment réservé.
      if (!isSyndicIdSegment(syndicId)) syndicId = null;
    }
    return { tenantId, syndicId };
  }, [location.pathname, tenantMembership?.tenantId]);

  // Mémorise la copropriété consultée, pour que le menu y revienne.
  useEffect(() => {
    const fromPath = contextFromPath(location.pathname);
    if (!fromPath.tenantId || !fromPath.syndicId) return;
    try {
      localStorage.setItem(lastSyndicKey(fromPath.tenantId), fromPath.syndicId);
    } catch {
      /* stockage indisponible : sans conséquence fonctionnelle */
    }
  }, [location.pathname]);

  // Le drawer se referme à la navigation : le laisser ouvert masquerait
  // l'écran qu'on vient d'atteindre.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  /**
   * Garde de portail. `TenantPortal/Layout` la portait dans un `useEffect` ;
   * `OwnerPortal/Layout` n'en avait AUCUNE, si bien qu'un locataire atteignant
   * /owner obtenait la coquille proprietaire (§4.3). La coquille unique la pose
   * pour les deux, et par un `<Navigate>` plutot qu'un effet : rediriger apres
   * le rendu laisse voir un instant l'ecran qu'on n'aurait pas du atteindre.
   */
  const redirectTo = isLoadingMembership ? null : portalRedirect(location.pathname, tenantClient?.clientType);

  // Type de l'espace, renvoyé par le serveur : un espace PARTICULIER a une
  // navigation réduite, quel que soit SUBSCRIPTION_ENFORCEMENT (voir
  // navigation/particulier.tsx). `null` tant qu'il n'est pas connu : menu
  // d'agence par défaut, l'API restant juge de chaque accès.
  const tenantType = useTenantType(
    navContext.tenantId,
    persona === 'collaborateur',
    tenantMembership?.tenant.type ?? null
  );
  const baseNav = persona && persona !== 'non-rattache' ? getNavigation()[persona] : null;
  const personaNav = useMemo(
    () =>
      baseNav && persona === 'collaborateur' && tenantType === 'PARTICULIER' ? particulierNavigation(baseNav) : baseNav,
    [baseNav, persona, tenantType]
  );

  /**
   * Menus coupes pour ce compte (Admin > Roles et permissions > Menus).
   * L'arbre du persona dit ce qui EXISTE ; cette carte dit ce que l'agence a
   * decide de montrer a ce role. Sans ce filtrage, l'ecran d'administration ne
   * serait qu'une declaration d'intention.
   */
  const {
    disabled: disabledMenuKeys,
    enabled: enabledMenuKeys,
    permissions,
    ready: menuAccessReady
  } = useMyMenuAccess(navContext.tenantId);
  const { failed: menuAccessFailed, retry: retryMenuAccess } = useMenuAccessReadFailure();
  // Abonnement de l'agence : seul le collaborateur a un menu d'agence.
  const { access: featureAccess, loading: featureAccessLoading } = useFeatureAccessState(
    navContext.tenantId,
    persona === 'collaborateur'
  );
  // Barrière « détenu en propre » (pack Patrimoine seul, lot P1) : masque les
  // entrées de gestion pour un tiers (mandat, relevés et comptes propriétaires).
  const ownAssetsOnly = useOwnAssetsOnly(navContext.tenantId, persona === 'collaborateur');

  /**
   * « Mon patrimoine » (portail propriétaire, lot P5) : masqué par un réglage
   * d'agence, pas par le RBAC — `null` tant que la réponse n'est pas arrivée
   * ou que le persona n'est pas propriétaire, pour ne jamais faire clignoter
   * l'entrée. Un échec réseau ne restreint pas (même garde-fou que les menus
   * coupés) : on retombe sur `true`.
   */
  const [ownerPatrimoineEnabled, setOwnerPatrimoineEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (persona !== 'proprietaire') {
      setOwnerPatrimoineEnabled(null);
      return;
    }
    let cancelled = false;
    ownerPortalPatrimoineService
      .getSettings()
      .then(settings => {
        if (!cancelled) setOwnerPatrimoineEnabled(settings.enabled);
      })
      .catch(() => {
        if (!cancelled) setOwnerPatrimoineEnabled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [persona]);

  // ImmoCopilot : même condition de montage que le bouton flottant. Un seul
  // appel d'état, partagé avec `CopilotRoot`.
  const showCopilot = persona === 'collaborateur' && tenantType !== 'PARTICULIER' && Boolean(navContext.tenantId);
  const copilotStatus = useCopilotStatus(navContext.tenantId, showCopilot);

  const effectiveDisabledMenuKeys = useMemo(
    () =>
      withAssistantMenu(
        withOwnerPatrimoineMenu(disabledMenuKeys, ownerPatrimoineEnabled),
        Boolean(copilotStatus?.enabled)
      ),
    [disabledMenuKeys, ownerPatrimoineEnabled, copilotStatus]
  );

  // Adresse tapée à la main d'un module hors abonnement : l'écran de refus
  // REMPLACE celui du module (mêmes droits que le menu ; nul tant que les
  // droits se lisent, en cas d'échec de lecture, pour un super-admin et hors
  // des routes d'agence : jamais de blocage à tort).
  const moduleNotIncluded = isAgencyPathNotIncluded(location.pathname, featureAccess);
  // Écran d'un module qui PEUT être hors abonnement : son montage attend la
  // réponse des droits, sinon un module non souscrit monterait (et lancerait
  // ses appels API, refusés en 403) avant de céder la place à l'écran de refus.
  // Le socle (contacts, biens, tableau de bord…) monte aussitôt.
  const awaitingModuleAccess = featureAccessLoading && featureForAgencyPath(location.pathname) !== null;

  const filteredNav = useFilteredNavigation(
    personaNav,
    effectiveDisabledMenuKeys,
    // Pendant la lecture des droits : socle seul, pas de menu complet qui clignote.
    featureAccessLoading ? CORE_ONLY_ACCESS : featureAccess,
    ownAssetsOnly,
    permissions,
    enabledMenuKeys
  );
  // Refus par défaut : tant que les droits et les menus coupés du collaborateur
  // ne sont pas lus, aucune entrée (BUG-2026-12-12-004). Le cadre reste posé,
  // donc pas de saut de mise en page ; l'API reste juge de chaque accès.
  const nav = useMemo<PersonaNav | null>(
    () =>
      filteredNav && filteredNav.id === 'collaborateur' && !menuAccessReady
        ? { ...filteredNav, tree: [], tabs: filteredNav.tabs.filter(tab => tab.href === MORE_TAB_HREF) }
        : filteredNav,
    [filteredNav, menuAccessReady]
  );

  // Refus d'abonnement (403 MODULE_NOT_INCLUDED / MODULE_READ_ONLY /
  // SUBSCRIPTION_READ_ONLY, 409 QUOTA_EXCEEDED) traduits en message clair, sur
  // l'instance centrale d'api-client, depuis ce chunk paresseux — voir
  // utils/subscription-denial-notice.ts (budget du chunk d'entrée). Le
  // `settingsPath` d'un QUOTA_EXCEEDED devient ici un vrai bouton, puisque
  // c'est ce chunk-ci qui a React et le routeur sous la main.
  const { notification } = AntApp.useApp();
  useEffect(
    () =>
      installSubscriptionDenialInterceptor(apiClient, {
        warning: ({ settingsPath, ...config }) =>
          notification.warning({
            ...config,
            btn: settingsPath ? (
              <Button size="small" type="primary" onClick={() => navigate(settingsPath)}>
                {t('Paramètres › Abonnement')}
              </Button>
            ) : undefined
          })
      }),
    [notification, navigate]
  );

  // Tant que le persona n'est pas tranché, on rend la coquille sans menu
  // plutôt qu'un menu faux : afficher le menu public à un collaborateur, même
  // une seconde, est pire que de n'afficher aucun menu.
  //
  // Page Assistant : plein écran sous son propre en-tête de marque. Ni menu
  // latéral, ni barre d'onglets, ni en-tête de la coquille : ses actions utiles
  // (cloche, messagerie, compte) passent dans l'en-tête de la page par
  // `ShellHeaderSlotContext`. Sous 992 px, le contenu n'a plus de marge — la
  // page calcule sa hauteur en conséquence (`pageHeight`, AssistantPage).
  const assistantPage = /\/assistant\/?$/.test(location.pathname);
  const showSidebar = Boolean(nav) && isDesktop && !assistantPage;
  const showRail = Boolean(nav) && isTablet && !assistantPage;
  const showTabs = Boolean(nav) && !isDesktop && !assistantPage && (nav?.tabs.length ?? 0) > 0;
  // Assistant plein cadre sous 992 px : aucune marge, y compris en bas.
  const fullBleed = assistantPage && !isDesktop;
  const canOpenDrawer = Boolean(nav) && !isDesktop;

  const sidebarWidth = showSidebar ? 256 : showRail ? 72 : 0;

  // Cloche et messagerie : dans l'en-tête de la coquille, ou dans celui de la
  // page Assistant quand la coquille masque le sien.
  // Espace PARTICULIER : l'API refuse ces compteurs (403), l'en-tête reste sans actions.
  const headerActions =
    tenantType !== 'PARTICULIER' &&
    ((persona === 'collaborateur' && navContext.tenantId) ||
      persona === 'proprietaire' ||
      persona === 'locataire' ||
      persona === 'coproprietaire') ? (
      <Suspense fallback={null}>
        <HeaderActions
          showAssistant={Boolean(persona === 'collaborateur' && !assistantPage && copilotStatus?.enabled)}
          isDesktop={isDesktop}
        />
      </Suspense>
    ) : null;

  /**
   * Action primaire de l'ecran courant, rendue en FAB sous 992 px (§4.3).
   * Elle est portee par la coquille et non par l'ecran : le Lot 1 ne refond
   * aucun ecran, et le bouton primaire du <PageHeader> arrivera avec le lot
   * qui refond l'ecran concerne.
   */
  const action = actionForPath(location.pathname, navContext.tenantId);

  if (redirectTo) return <Navigate to={redirectTo} replace />;

  /**
   * Compte authentifie rattache a rien : ni agence, ni bail, ni bien. Ce n'est
   * pas un persona, c'est un etat de compte — il n'a aucune destination, donc
   * ni sidebar, ni barre d'onglets, ni action flottante. On rend l'ecran
   * dedie a la place de la coquille, quelle que soit la route demandee.
   */
  if (persona === 'non-rattache') {
    return <AccountNotLinked />;
  }

  return (
    <HelpProvider
      tenantId={navContext.tenantId}
      featureAccess={featureAccess}
      copilotAvailable={showCopilot && Boolean(copilotStatus?.enabled) && !assistantPage}
    >
      {/* Le bandeau d'accès support est monté au-dessus des routes
          (`SupportAccessBanner`, App.tsx) ; la coquille se place sous lui
          par `--impersonation-banner-h`, nulle hors accès support. */}
      {/* Lien d'évitement : premier élément atteint au clavier. */}
      <a
        href="#main"
        className="it-skip-link"
        onClick={event => {
          event.preventDefault();
          const main = document.getElementById('main');
          main?.focus();
          main?.scrollIntoView?.();
        }}
      >
        {t('Aller au contenu principal')}
      </a>
      <Layout
        style={{ minHeight: 'calc(100vh - var(--impersonation-banner-h, 0px))', background: 'var(--surface-page)' }}
      >
        {(showSidebar || showRail) && nav && (
          <AppNavigation persona={nav} context={navContext} variant={showRail ? 'rail' : 'sidebar'} />
        )}

        <Layout
          style={{
            marginInlineStart: sidebarWidth,
            background: 'var(--surface-page)',
            transitionProperty: 'margin-inline-start',
            transitionDuration: 'var(--duration-base)',
            transitionTimingFunction: 'var(--ease-standard)'
          }}
        >
          <TenantSuspendedBanner />
          {persona === 'collaborateur' && menuAccessFailed && <MenuAccessErrorBanner onRetry={retryMenuAccess} />}
          {!assistantPage && (
            <AppHeader
              actions={headerActions}
              onOpenNavigation={
                canOpenDrawer
                  ? () => {
                      setDrawerOnlyMore(false);
                      setDrawerOpen(true);
                    }
                  : undefined
              }
            />
          )}

          <Layout.Content
            id="main"
            role="main"
            // Cible focalisable par programme du lien d'évitement.
            tabIndex={-1}
            style={{
              padding: fullBleed ? 0 : 'var(--page-padding)',
              // Réserve la hauteur de la barre d'onglets, sinon le dernier
              // élément d'une liste passe dessous.
              paddingBottom: fullBleed
                ? 0
                : showTabs
                  ? 'calc(var(--control-h-lg) + var(--space-6) + env(safe-area-inset-bottom, 0px))'
                  : 'var(--page-padding)'
            }}
          >
            {/* Le squelette remplace le `Spin` plein écran : la coquille est
              déjà peinte, seul le contenu manque (§5.6). */}
            <Suspense fallback={<SkeletonDetail aria-label={t("Chargement de l'écran")} />}>
              {awaitingModuleAccess ? (
                <SkeletonDetail aria-label={t("Chargement de l'écran")} />
              ) : moduleNotIncluded ? (
                <ModuleNotIncluded
                  settingsPath={navContext.tenantId ? `/tenant/${navContext.tenantId}/settings/abonnement` : undefined}
                />
              ) : (
                <ShellHeaderSlotContext.Provider
                  value={
                    assistantPage ? (
                      <>
                        {headerActions}
                        <UserMenu />
                      </>
                    ) : null
                  }
                >
                  <Outlet />
                </ShellHeaderSlotContext.Provider>
              )}
            </Suspense>
          </Layout.Content>
        </Layout>

        {!isDesktop && action && (
          <Button
            type="primary"
            shape="circle"
            size="large"
            icon={action.icon}
            aria-label={action.label}
            onClick={() => navigate(action.href)}
            style={{
              position: 'fixed',
              insetInlineEnd: 'var(--space-4)',
              // Au-dessus de la barre d'onglets, jamais dessus.
              bottom: showTabs
                ? 'calc(var(--control-h-lg) + var(--space-4) + env(safe-area-inset-bottom, 0px))'
                : 'calc(var(--space-4) + env(safe-area-inset-bottom, 0px))',
              zIndex: 'var(--z-bottom-bar)' as unknown as number,
              width: 56,
              height: 56,
              boxShadow: 'var(--shadow-lg)'
            }}
          />
        )}

        {showCopilot && navContext.tenantId && (
          <Suspense fallback={null}>
            <CopilotRoot
              tenantId={navContext.tenantId}
              status={copilotStatus}
              hasTabs={showTabs}
              hasAction={Boolean(action)}
              isDesktop={isDesktop}
            />
          </Suspense>
        )}

        {showTabs && nav && (
          <BottomTabBar
            tabs={nav.tabs}
            context={navContext}
            onOpenMore={() => {
              setDrawerOnlyMore(true);
              setDrawerOpen(true);
            }}
          />
        )}

        {nav && (
          <Drawer
            placement={rtl ? 'right' : 'left'}
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            // Bouton de fermeture VISIBLE : `closable={false}` obligeait à taper
            // le masque, geste ni découvrable ni accessible au clavier (§4.2).
            closable
            title={t('Navigation')}
            size={288}
            styles={{
              // Sous le bandeau d'accès support, jamais dessous (0 hors accès).
              root: { insetBlockStart: 'var(--impersonation-banner-h, 0px)' },
              body: { padding: 0, background: 'var(--surface-nav)' },
              header: { background: 'var(--surface-nav)', borderBottom: 'none' }
            }}
            classNames={{ header: 'app-drawer-header' }}
          >
            <AppNavigation
              persona={nav}
              context={navContext}
              variant="drawer"
              onlyMore={drawerOnlyMore}
              onNavigate={() => setDrawerOpen(false)}
            />
          </Drawer>
        )}
      </Layout>
    </HelpProvider>
  );
};
