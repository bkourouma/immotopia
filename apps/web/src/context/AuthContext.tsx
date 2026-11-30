import React, { createContext, useState, useEffect, useRef, ReactNode } from 'react';
import { login as loginApi, logout as logoutApi, getMe } from '../services/auth-service';
import {
  User,
  LoginCredentials,
  AuthContextType,
  TenantMembership,
  TenantClient,
  AvailableTenant,
  ImpersonationInfo
} from '../types/auth-types';
import apiClient, { refreshSession } from '../utils/api-client';
import { getStoredActiveTenantId, setStoredActiveTenantId } from '../utils/active-tenant';
import { isPublicTokenPath } from '../utils/public-routes';
import { userHasPermission } from '../utils/permissions';
import { t } from '../i18n/t';
import { LANGUAGE_STORAGE_KEY } from '../i18n/config';
import { getSafeRedirectPath } from '../utils/safe-redirect';
import { IMPERSONATION_ACTIVE_EVENT, setImpersonationActive } from '../utils/impersonation-state';
import { purgeIfAccountChanged, purgePersonalLocalData } from '../utils/personal-local-data';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Le serveur n'a pas pu répondre : pas de réponse du tout (réseau coupé,
 * délai dépassé) ou une erreur 5xx. À distinguer d'une vraie réponse (401
 * session invalide, 403, 404...) qui, elle, dit quelque chose du compte.
 */
export function isServerUnreachable(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return status === undefined || status >= 500;
}

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tenantMembership, setTenantMembership] = useState<TenantMembership | null>(null);
  const [tenantClient, setTenantClient] = useState<TenantClient | null>(null);
  const [isLoadingMembership, setIsLoadingMembership] = useState(false);
  /**
   * Vrai quand le compte ou l'agence n'ont pas pu être lus parce que l'API ne
   * répondait pas (panne réseau, délai dépassé, 5xx). Ce n'est PAS une perte
   * de session : seule une vraie réponse 401 en est une. L'écran propose alors
   * « Réessayer » au lieu de renvoyer vers la connexion ou d'annoncer « aucune
   * agence » (BUG-2026-11-04-044).
   */
  const [loadError, setLoadError] = useState(false);
  /**
   * Compte pour lequel l'appartenance (agence, client de portail) a déjà été
   * résolue au moins une fois.
   *
   * Sans lui, un rechargement de page ouvrait une fenêtre d'un rendu : la
   * session était établie (`isLoading` à false, `isAuthenticated` à true)
   * mais `refreshMembership` n'avait pas encore démarré (il part d'un effet
   * APRÈS ce rendu), donc `isLoadingMembership` valait false et
   * `tenantClient` null. La coquille concluait « ni propriétaire, ni
   * locataire, ni copropriétaire » et renvoyait vers `/dashboard`, qui
   * renvoyait à son tour vers la racine du portail : une adresse profonde
   * (`/copropriete/lots/<id>`, `/owner/properties/<id>`...) collée dans la
   * barre d'adresse revenait silencieusement à l'accueil du portail, sans que
   * l'écran demandé ne soit jamais monté (constat de recette, portail
   * copropriétaire 13.5). Tant que ce compte n'est pas celui connecté,
   * l'appartenance est tenue pour « en cours de chargement ».
   */
  const [membershipResolvedFor, setMembershipResolvedFor] = useState<string | null>(null);
  const [availableTenants, setAvailableTenants] = useState<AvailableTenant[]>([]);
  /** Accès support en cours, lu sur `/auth/me` (jamais déduit côté client). */
  const [impersonation, setImpersonation] = useState<ImpersonationInfo | null>(null);

  /**
   * Pose l'état d'accès support d'une réponse `/auth/me`. L'agence consultée
   * devient l'agence active : le changement de compte vient de purger la
   * mémorisée, et un client ou membre de plusieurs agences doit tomber sur
   * celle que le super-admin a choisie (en-tête `X-Portal-Tenant-Id` compris).
   */
  const applyImpersonation = (me: any): void => {
    const info: ImpersonationInfo | null = me?.impersonation ?? me?.user?.impersonation ?? null;
    setImpersonationActive(Boolean(info));
    setImpersonation(info);
    if (info?.tenantId) setStoredActiveTenantId(info.tenantId);
  };

  /**
   * Copie brute de la dernière réponse `/tenants/my-memberships`, gardée pour
   * que `switchTenant` change d'agence sans nouvel appel réseau : c'est un
   * changement de sélection parmi des données déjà en main, pas une
   * resynchronisation.
   */
  const rawMembershipsRef = useRef<{ asMember: any[]; asClient: any[] }>({ asMember: [], asClient: [] });

  /**
   * Référence vers `utils/tenant-selection.ts` une fois chargé — posée par
   * `refreshMembership`, relue par `switchTenant` pour rester synchrone : pas
   * de second `import()` à attendre. `switchTenant` n'est jamais proposé à
   * l'utilisateur avant qu'un premier `refreshMembership` ait chargé ce
   * module — sans lui, `availableTenants` resterait vide et `<TenantSwitcher>`
   * ne rendrait rien.
   */
  const tenantSelectionRef = useRef<typeof import('../utils/tenant-selection') | null>(null);

  /** Relance la lecture de la session (posée par l'effet de montage). */
  const loadSessionRef = useRef<(() => Promise<void>) | null>(null);

  // Fetch tenant membership and client status
  const refreshMembership = async (): Promise<void> => {
    // Une panne précédente ne doit pas survivre à cette relecture, même pour un
    // compte qui n'a pas d'appartenance à charger (SUPER_ADMIN).
    setLoadError(false);
    if (!user || user.globalRole === 'SUPER_ADMIN') {
      setTenantMembership(null);
      setTenantClient(null);
      setAvailableTenants([]);
      rawMembershipsRef.current = { asMember: [], asClient: [] };
      setMembershipResolvedFor(user?.id ?? null);
      return;
    }

    const resolvingFor = user.id;
    setIsLoadingMembership(true);
    setLoadError(false);
    try {
      const response = await apiClient.get('/tenants/my-memberships');
      if (response.data.success && response.data.data) {
        const memberships = response.data.data;
        const asClient = Array.isArray(memberships.asClient) ? memberships.asClient : [];
        const asMember = Array.isArray(memberships.asMember) ? memberships.asMember : [];
        rawMembershipsRef.current = { asMember, asClient };

        // Agence mémorisée par un geste explicite du sélecteur (voir
        // `utils/active-tenant.ts`) : elle prime sur « la première active »,
        // tant qu'elle désigne encore une agence à laquelle l'utilisateur
        // appartient toujours.
        const storedTenantId = getStoredActiveTenantId();

        // La sélection (agence courante, liste du sélecteur) est un module à
        // part, chargé ici à la demande : elle ne sert qu'après cette réponse
        // réseau déjà attendue, elle n'a donc rien à faire dans le chunk
        // d'entrée (REFONTE_UI_UX.md §8.1) — voir `utils/tenant-selection.ts`.
        const tenantSelection = await import('../utils/tenant-selection');
        tenantSelectionRef.current = tenantSelection;
        const selection = tenantSelection.selectTenants(asMember, asClient, storedTenantId);
        setTenantClient(selection.tenantClient);
        setTenantMembership(selection.tenantMembership);
        setAvailableTenants(selection.availableTenants);
      } else {
        setTenantMembership(null);
        setTenantClient(null);
        setAvailableTenants([]);
        rawMembershipsRef.current = { asMember: [], asClient: [] };
      }
    } catch (error: any) {
      console.error('Error fetching membership:', error);
      // Sans réponse du serveur (réseau, délai) ou sur un 5xx, on ne sait
      // pas si le compte a une agence : « aucune agence » serait un mensonge.
      if (isServerUnreachable(error)) setLoadError(true);
      setTenantMembership(null);
      setTenantClient(null);
      setAvailableTenants([]);
      rawMembershipsRef.current = { asMember: [], asClient: [] };
    } finally {
      setIsLoadingMembership(false);
      setMembershipResolvedFor(resolvingFor);
    }
  };

  // Voir `membershipResolvedFor` : connecté, mais appartenance pas encore
  // résolue pour CE compte = chargement en cours. Le super-admin n'a pas
  // d'appartenance à attendre.
  const membershipPending = Boolean(
    isAuthenticated && user && user.globalRole !== 'SUPER_ADMIN' && membershipResolvedFor !== user.id
  );

  /**
   * Change l'agence courante parmi `availableTenants`, depuis les données
   * déjà chargées par `refreshMembership` — pas de nouvel appel réseau.
   * `<TenantSwitcher>` enchaîne avec `queryClient.clear()` et une navigation
   * vers le tableau de bord ; `AuthContext` n'a pas connaissance de React
   * Query et ne s'en charge pas.
   */
  const switchTenant = (tenantId: string): void => {
    const tenantSelection = tenantSelectionRef.current;
    if (!tenantSelection) return;
    const { asMember, asClient } = rawMembershipsRef.current;

    const membership = asMember.find((m: any) => m?.status === 'ACTIVE' && m?.tenant?.id === tenantId);
    if (membership) {
      setStoredActiveTenantId(tenantId);
      setTenantMembership(tenantSelection.buildTenantMembership(membership));
      return;
    }

    const client = asClient.find(
      (c: any) =>
        c?.tenant?.id === tenantId &&
        (c?.clientType === 'OWNER' || c?.clientType === 'RENTER' || c?.clientType === 'CO_OWNER')
    );
    if (client) {
      setStoredActiveTenantId(tenantId);
      setTenantClient(tenantSelection.buildTenantClient(client));
    }
  };

  // Check authentication on mount
  useEffect(() => {
    /**
     * UN 401 SUR `/auth/me` NE VEUT PAS DIRE « PAS CONNECTÉ ».
     *
     * Le cookie d'accès vit quinze minutes, celui de rafraîchissement sept
     * jours. Le minuteur qui renouvelle le premier toutes les quatorze
     * minutes meurt avec la page : qui ferme son onglet et revient une demi-
     * heure plus tard a donc un cookie d'accès périmé — le navigateur ne
     * l'envoie plus du tout — et un cookie de rafraîchissement parfaitement
     * valable.
     *
     * Toutes les autres requêtes s'en tirent : l'intercepteur d'`api-client`
     * rattrape leur 401, rafraîchit la session et les rejoue. `/auth/me` en
     * est exclue, et c'est délibéré — un visiteur anonyme sur l'écran de
     * connexion n'a rien à rafraîchir, et une boucle serait pire. Mais
     * l'exclusion valait aussi pour le cas d'à côté : la session vivait, et
     * l'écran renvoyait quand même vers la connexion. « Se souvenir de moi »
     * ne tenait pas quinze minutes.
     *
     * On tente donc UN rafraîchissement, une seule fois, avant de conclure.
     * S'il échoue, c'est qu'il n'y avait vraiment plus de session, et on
     * conclut comme avant. Le seul coût est une requête de plus pour le
     * visiteur anonyme, sur le seul écran de connexion.
     *
     * Le geste est posé ICI plutôt que dans l'intercepteur : y ouvrir
     * `/auth/me` exposerait toutes ses autres utilisations à une boucle,
     * alors que ce démarrage-ci sait qu'il ne s'exécute qu'une fois.
     *
     * Il passe par `refreshSession` d'`api-client`, et non par le service —
     * ce fichier ne doit plus jamais appeler `auth-service.refreshToken`.
     * Les jetons sont rotés côté serveur : deux rafraîchissements concurrents
     * présentent le même jeton, le premier le fait tourner, et le second
     * ressemble alors à un rejeu de jeton volé, que le serveur punit d'une
     * déconnexion complète. La trace réseau du 20 septembre 2026 a montré ce
     * second appel partir en 401, à côté du premier en 200.
     */
    const checkAuth = async () => {
      const lire = async (): Promise<void> => {
        const response = await getMe();
        if (response.success && response.user) {
          // Avant `setUser` : l'agence active mémorisée d'un autre compte doit
          // être effacée avant que `refreshMembership` ne la relise.
          purgeIfAccountChanged(response.user.id);
          applyImpersonation(response);
          setUser(response.user);
          setIsAuthenticated(true);
          return;
        }
        setUser(null);
        setIsAuthenticated(false);
      };

      try {
        await lire();
      } catch (error: any) {
        const jetonExpire = error.response?.status === 401;

        // Une seule tentative, et elle ne peut pas boucler : `checkAuth` ne
        // s'exécute qu'au montage, et `/auth/refresh` est elle-même exclue
        // du rattrapage de l'intercepteur.
        if (jetonExpire) {
          try {
            await refreshSession();
            await lire();
            return;
          } catch (refreshError: any) {
            // Panne réseau / 5xx pendant le rafraîchissement : on ignore si
            // la session existe encore, donc on ne conclut pas à « pas
            // connecté » (voir plus bas).
            if (isServerUnreachable(refreshError)) {
              setLoadError(true);
            }
            // Sinon le rafraîchissement a été refusé : il n'y avait pas de
            // session à reprendre, situation ordinaire d'un visiteur anonyme,
            // rien à journaliser.
          }
        } else {
          console.error('Auth check error:', error);
          // Aucune réponse du serveur ou 5xx : ce n'est pas un 401. Une
          // panne ne doit pas passer pour une session perdue (BUG-044).
          if (isServerUnreachable(error)) {
            setLoadError(true);
          }
        }

        setUser(null);
        setIsAuthenticated(false);
      } finally {
        setIsLoading(false);
      }
    };

    // Rejouée par « Réessayer » (`retryLoad`) après une panne.
    loadSessionRef.current = async () => {
      setLoadError(false);
      setIsLoading(true);
      await checkAuth();
    };

    // Page publique à jeton : pas d'amorçage d'authentification (aucun 401 inutile).
    if (isPublicTokenPath(window.location.pathname)) {
      setIsLoading(false);
      return;
    }

    checkAuth();
  }, []);

  // Fetch membership when user changes
  useEffect(() => {
    if (user && isAuthenticated) {
      refreshMembership();
    } else {
      setTenantMembership(null);
      setTenantClient(null);
    }
  }, [user, isAuthenticated]);

  // Un autre onglet a ouvert un accès support (409 IMPERSONATION_ACTIVE sur /auth/refresh) :
  // relire /auth/me pour passer en mode support. Aucune déconnexion, aucune boucle (le minuteur
  // ci-dessous s'arrête dès que `impersonation` est posé).
  useEffect(() => {
    const onActive = () => {
      void getMe()
        .then(response => {
          if (response.success && response.user) {
            applyImpersonation(response);
            setUser(response.user);
          }
        })
        .catch(() => undefined);
    };
    window.addEventListener(IMPERSONATION_ACTIVE_EVENT, onActive);
    return () => window.removeEventListener(IMPERSONATION_ACTIVE_EVENT, onActive);
  }, []);

  // Auto-refresh token before expiry
  useEffect(() => {
    // Pas de renouvellement pendant un accès support : la session a sa propre
    // durée, et un refus ici ne doit pas déconnecter le super-admin.
    if (!isAuthenticated || impersonation) return;

    const interval = setInterval(
      async () => {
        try {
          await refreshSession();
        } catch (error: any) {
          // Seul un refus d'authentification (401/403) prouve la perte de la
          // session. Réseau coupé, 5xx ou 429 : on réessaiera au tour suivant.
          const status = error?.response?.status;
          if (isAuthenticated && (status === 401 || status === 403)) {
            await logout();
          }
        }
      },
      14 * 60 * 1000
    ); // Refresh every 14 minutes (before 15 min expiry)

    return () => clearInterval(interval);
  }, [isAuthenticated, impersonation]);

  const login = async (credentials: LoginCredentials): Promise<void> => {
    setIsLoading(true);
    setError(null);

    try {
      const response = await loginApi(credentials);
      if (response.success && response.user) {
        // La réponse de connexion ne porte pas les appartenances ni leurs
        // droits : on les lit sur `/auth/me`, en UN seul `setUser`, pour ne pas
        // relancer deux fois le chargement des agences. Un échec ici n'empêche
        // pas la connexion : sans droits connus, les gardes d'écran refusent
        // de conclure à l'accès et le serveur tranche.
        let loggedUser: User = response.user;
        try {
          const me = await getMe();
          if (me?.success && me.user) loggedUser = me.user;
        } catch {
          // Repli sur la réponse de connexion.
        }
        // Compte différent du dernier connecté sur ce navigateur : ses données
        // personnelles locales (brouillons, agence active...) ne sont pas
        // pour celui-ci (contre-audit A4). Avant `setUser`, pour que
        // `refreshMembership` ne relise pas l'agence active du précédent.
        purgeIfAccountChanged(loggedUser.id);
        setImpersonationActive(false);
        setImpersonation(null);
        setLoadError(false);
        setUser(loggedUser);
        setIsAuthenticated(true);
      } else {
        throw new Error(response.message || t('Erreur de connexion'));
      }
    } catch (error: any) {
      const errorMessage = error.response?.data?.message || error.message || t('Erreur de connexion');
      setError(errorMessage);
      setUser(null);
      setIsAuthenticated(false);
      throw new Error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async (options?: { redirectTo?: string }): Promise<void> => {
    setIsLoading(true);
    setError(null);

    try {
      await logoutApi();
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setUser(null);
      setIsAuthenticated(false);
      setIsLoading(false);
      // Un choix de langue explicite mémorisé localement (`LanguageProvider`,
      // `persist: true`) doit rester au compte qui l'a fait, pas traîner sur
      // un poste partagé : sans ce nettoyage, `LanguagePreferenceSync`
      // prenait ce reliquat pour un choix du COMPTE SUIVANT à se connecter
      // sur ce navigateur et le lui remontait, même sans préférence
      // enregistrée. Sans risque de perte : si ce choix venait d'être fait
      // en session, il est déjà sur le compte qui se déconnecte.
      try {
        window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
      } catch {
        // Stockage refusé : rien à nettoyer.
      }
      // Données personnelles locales (brouillons d'états des lieux, téléphone
      // du payeur, hypothèses de rendement, agence active mémorisée
      // `immotopia.activeTenantId`) : à ne pas laisser au compte suivant.
      purgePersonalLocalData();
      // Chemin interne uniquement : jamais d'URL absolue, de "//" ni de "\\" (redirection ouverte).
      window.location.href = getSafeRedirectPath(options?.redirectTo, '/login');
    }
  };

  const refresh = async (): Promise<void> => {
    try {
      await refreshSession();
    } catch (error: any) {
      // Déconnexion seulement si le serveur refuse la session (401/403) ;
      // une panne ou un 429 n'est pas une perte de session.
      const status = error?.response?.status;
      if (isAuthenticated && (status === 401 || status === 403)) {
        await logout();
      }
      throw error;
    }
  };

  /**
   * « Réessayer » après une panne : relit le compte si la session n'avait pas
   * pu être lue, sinon seulement l'appartenance (agence).
   */
  const retryLoad = async (): Promise<void> => {
    if (user && isAuthenticated) {
      await refreshMembership();
      return;
    }
    await loadSessionRef.current?.();
  };

  const clearError = (): void => {
    setError(null);
  };

  const value: AuthContextType = {
    user,
    isAuthenticated,
    isLoading,
    error,
    impersonation,
    tenantMembership,
    tenantClient,
    isLoadingMembership: isLoadingMembership || membershipPending,
    loadError,
    retryLoad,
    availableTenants,
    activeTenantId: tenantMembership?.tenantId ?? tenantClient?.tenantId ?? null,
    memberships: user?.memberships ?? [],
    hasPermission: (tenantId, permission) => isAuthenticated && userHasPermission(user, tenantId, permission),
    login,
    logout,
    register: async () => {
      throw new Error(t('Register should be handled separately'));
    },
    refreshToken: refresh,
    clearError,
    refreshMembership,
    switchTenant
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = React.useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export default AuthContext;
