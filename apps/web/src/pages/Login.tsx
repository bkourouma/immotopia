import React, { Suspense, lazy, useState } from 'react';
import { useNavigate, Link, Navigate, useSearchParams } from 'react-router-dom';
import { Form, Input, Button, Card, Alert, Checkbox, Divider, Space, Typography } from 'antd';
import { LoginOutlined } from '@ant-design/icons';
import { useAuth } from '../hooks/useAuth';
import { LoginCredentials } from '../types/auth-types';
import { API_ORIGIN } from '../config/api';
import logoImmoTopia from '../assets/logo-immotopia.png';
import { t } from '../i18n/t';
import { InstallAppButton } from '../components/pwa/InstallAppButton';
import { getSafeRedirectPath } from '../utils/safe-redirect';

const { Title, Text, Paragraph } = Typography;

/**
 * Écran de connexion.
 *
 * Le menu déroulant « Choisir un compte de test » (un compte par pack
 * d'abonnement, plus les comptes historiques) s'affiche en `npm run dev`
 * (DEV) et sur le build de démonstration quand `VITE_SHOW_DEMO_ACCOUNTS=true`
 * est passé à Vite — c'est le cas de l'image `immotopia-saas-web` du staging.
 * Sans ce flag, le menu est éliminé du bundle, identifiants compris.
 *
 * Une seule colonne de 420 px, avec ou sans le menu : il prend place dans la
 * carte, au-dessus du champ e-mail.
 */

const showDemoAccounts = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEMO_ACCOUNTS === 'true';

/** Menu de comptes de démonstration. `null` si le flag de build est absent. */
const DevAccountsSelect = showDemoAccounts ? lazy(() => import('../dev/DevAccountsSelect')) : null;

function getRedirectTarget(searchParams: URLSearchParams): string {
  // Sécurité : uniquement un chemin interne de l'application (voir `safe-redirect`).
  return getSafeRedirectPath(searchParams.get('redirect'), '/dashboard');
}

function googleOAuthErrorMessage(reason: string | null): string | null {
  if (!reason) return null;
  if (reason === 'google_unavailable') {
    return t("La connexion Google n'est pas encore configurée sur ce serveur.");
  }
  if (reason === 'invalid_state' || reason === 'auth_failed') {
    return t('La connexion Google a échoué. Réessayez.');
  }
  return null;
}

/**
 * Un échec réseau remonte avec le texte brut du navigateur (« Network Error »,
 * « Failed to fetch »), en anglais et sans piste : on le remplace par une
 * phrase qui dit quoi faire. Les refus du serveur (identifiants, compte
 * verrouillé…) arrivent déjà rédigés et passent tels quels.
 */
function messageDeConnexion(message: string | null): string | null {
  if (!message) return null;
  if (/network error|failed to fetch|load failed|timeout/i.test(message)) {
    return t('Impossible de joindre le serveur. Vérifiez votre connexion internet puis réessayez.');
  }
  return message;
}

export const Login: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, error, clearError, isLoading, isAuthenticated } = useAuth();
  const [form] = Form.useForm();

  // Adresse chargée depuis le menu de démonstration : c'est la valeur affichée
  // par ce menu. Vaut `undefined` en production et tant que rien n'est choisi.
  const [pickedEmail, setPickedEmail] = useState<string | undefined>(undefined);

  const handleSubmit = async (values: LoginCredentials): Promise<void> => {
    clearError();
    try {
      await login(values);
      navigate(getRedirectTarget(searchParams), { replace: true });
    } catch (err) {
      // `error` du contexte porte déjà le message affiché dans l'Alert.
      console.error('Login error:', err);
    }
  };

  const googleError = googleOAuthErrorMessage(searchParams.get('error'));
  const displayedError = messageDeConnexion(error) || googleError;
  // Retour de l'écran d'acceptation d'invitation : on dit que la suite logique est de se connecter.
  const invitationAcceptee = searchParams.get('invite') === 'accepted';

  const handleGoogleLogin = (): void => {
    window.location.href = `${API_ORIGIN}/api/auth/google`;
  };

  /**
   * Charge un compte de démonstration dans le formulaire.
   *
   * On remplit, on ne soumet pas : on voit quel compte part avant qu'il parte.
   * L'erreur affichée est effacée au passage, sinon l'échec du compte
   * précédent resterait à l'écran au-dessus d'identifiants qui n'ont plus rien
   * à voir avec lui.
   */
  const handlePickDevAccount = (account: { email: string; password: string }): void => {
    clearError();
    setPickedEmail(account.email);
    form.setFieldsValue({ email: account.email, password: account.password });
  };

  /** Vide le formulaire quand le choix du menu de démonstration est effacé. */
  const handleClearDevAccount = (): void => {
    clearError();
    setPickedEmail(undefined);
    form.setFieldsValue({ email: undefined, password: undefined });
  };

  // Session déjà ouverte : le formulaire n'a pas lieu d'être (lien de notification
  // `/login?redirect=…`). Exception `invite=accepted` : AcceptInvitePage y envoie un compte
  // connecté pour qu'il se reconnecte et relise ses appartenances. `reauth=1`, posé par
  // `redirectToLogin` (rafraîchissement refusé) et par `AcceptInvitePage` (`INVITATION_REQUIRES_LOGIN`),
  // garde aussi le formulaire : sans lui, un `/auth/me` encore valide ferait tourner la page en boucle.
  if (isAuthenticated && !invitationAcceptee && searchParams.get('reauth') !== '1') {
    return <Navigate to={getRedirectTarget(searchParams)} replace />;
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--surface-page)',
        padding: 'var(--space-8) var(--page-padding)'
      }}
    >
      <div style={{ maxWidth: 420, width: '100%' }}>
        <Space orientation="vertical" size="large" style={{ width: '100%' }}>
          <div style={{ textAlign: 'center' }}>
            {/* Le logo EST le titre de l'écran : le doubler d'un « Bienvenue sur
                ImmoTopia » répéterait au lecteur d'écran un nom qu'il vient de
                lire dans l'`alt`. Le `h1` porte donc l'image. */}
            <Title level={1} style={{ marginBottom: 'var(--space-4)' }}>
              <img
                src={logoImmoTopia}
                alt={t("ImmoTopia, l'ERP immobilier le plus complet")}
                width={176}
                height={54}
                style={{ display: 'block', margin: '0 auto', width: '100%', maxWidth: 176, height: 'auto' }}
              />
            </Title>
            <Paragraph type="secondary" style={{ marginBottom: 0 }}>
              {t('Connectez-vous à votre compte ou')} <Link to="/register">{t('créez un nouveau compte')}</Link>
            </Paragraph>
          </div>

          <Card>
            {/* Pas d'`autoComplete="off"` : il empêche le gestionnaire de mots de passe de remplir
                les champs. Chaque champ déclare lui-même son `autoComplete`. */}
            <Form form={form} layout="vertical" onFinish={handleSubmit} scrollToFirstError={{ focus: true }}>
              {DevAccountsSelect && (
                <Form.Item style={{ marginBottom: 'var(--space-4)' }}>
                  <Suspense fallback={null}>
                    <DevAccountsSelect
                      onPick={handlePickDevAccount}
                      onClear={handleClearDevAccount}
                      activeEmail={pickedEmail}
                    />
                  </Suspense>
                </Form.Item>
              )}

              {invitationAcceptee && !displayedError && (
                <Alert
                  message={t('Invitation acceptée. Connectez-vous pour accéder à votre espace.')}
                  type="success"
                  showIcon
                  style={{ marginBottom: 'var(--space-4)' }}
                />
              )}

              {displayedError && (
                <Alert
                  message={displayedError}
                  type="error"
                  showIcon
                  closable
                  onClose={clearError}
                  style={{ marginBottom: 'var(--space-4)' }}
                />
              )}

              <Form.Item
                label={t('Adresse email')}
                name="email"
                rules={[
                  { required: true, message: t("L'adresse email est requise.") },
                  { type: 'email', message: t('Veuillez entrer une adresse email valide.') }
                ]}
              >
                {/* Pas de `size` explicite : `componentSize` du ConfigProvider
                    donne 44 px et 16 px sous 992 px, 36 px et 14 px au-dessus. */}
                <Input
                  placeholder={t('vous@example.com')}
                  autoComplete="username"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                />
              </Form.Item>

              <Form.Item
                label={t('Mot de passe')}
                name="password"
                rules={[{ required: true, message: t('Le mot de passe est requis.') }]}
              >
                <Input.Password placeholder="••••••••" autoComplete="current-password" />
              </Form.Item>

              <Form.Item>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 'var(--space-3)',
                    flexWrap: 'wrap'
                  }}
                >
                  <Form.Item name="remember" valuePropName="checked" noStyle>
                    <Checkbox>{t('Se souvenir de moi')}</Checkbox>
                  </Form.Item>
                  <Link to="/forgot-password">{t('Mot de passe oublié ?')}</Link>
                </div>
              </Form.Item>

              <Form.Item style={{ marginBottom: 0 }}>
                <Button type="primary" htmlType="submit" block loading={isLoading} icon={<LoginOutlined />}>
                  {t('Se connecter')}
                </Button>
              </Form.Item>

              <div style={{ marginTop: 'var(--space-3)' }}>
                <InstallAppButton block />
              </div>

              <Divider>{t('Ou continuer avec')}</Divider>

              <Form.Item style={{ marginBottom: 0 }}>
                {/* Google en secondaire : bouton `default`, pas `primary`. */}
                <Button
                  block
                  onClick={handleGoogleLogin}
                  disabled={isLoading}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 'var(--space-2)'
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  <Text>{t('Se connecter avec Google')}</Text>
                </Button>
              </Form.Item>
            </Form>
          </Card>
        </Space>
      </div>
    </div>
  );
};
