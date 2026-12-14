import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Button, Dropdown, Space, Typography } from 'antd';
import type { MenuProps } from 'antd';
import {
  DownloadOutlined,
  LogoutOutlined,
  QuestionCircleOutlined,
  SettingOutlined,
  UserOutlined
} from '@ant-design/icons';
import { promptInstall, useInstallState } from '../../pwa/install';
import { useAuth } from '../../hooks/useAuth';
import { HELP_CENTER_PATH } from '../../help/paths';
import { t } from '../../i18n/t';

const { Text } = Typography;

export interface UserMenuProps {
  /** Affiche le nom et le rôle à côté de l'avatar (en-tête large). */
  showName?: boolean;
  /** Classe du bouton, pour l'habiller sur un fond sombre. */
  className?: string;
}

const initials = (name: string) =>
  name
    .split(' ')
    .map(part => part[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

/**
 * Menu du compte (profil, paramètres, aide, installation, déconnexion).
 * Partagé par l'en-tête de la coquille et l'en-tête de la page Assistant.
 */
export const UserMenu: React.FC<UserMenuProps> = ({ showName = false, className }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const installState = useInstallState();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const items: MenuProps['items'] = [
    {
      key: 'profile',
      label: t('Profil'),
      icon: <UserOutlined />,
      onClick: () => navigate('/settings/profile')
    },
    {
      key: 'settings',
      label: t('Paramètres'),
      icon: <SettingOutlined />,
      onClick: () => navigate('/settings')
    },
    {
      key: 'help-center',
      label: t("Centre d'aide"),
      icon: <QuestionCircleOutlined />,
      onClick: () => navigate(HELP_CENTER_PATH)
    },
    ...(installState === 'prompt'
      ? [
          {
            key: 'install',
            label: t("Installer l'application"),
            icon: <DownloadOutlined />,
            onClick: () => void promptInstall()
          }
        ]
      : []),
    { type: 'divider' },
    {
      key: 'logout',
      label: t('Déconnexion'),
      icon: <LogoutOutlined />,
      danger: true,
      onClick: handleLogout
    }
  ];

  return (
    <Dropdown menu={{ items }} placement="bottomRight" trigger={['click']}>
      <Button
        type="text"
        className={className}
        aria-label={t('Menu du compte')}
        style={{ height: 'auto', padding: 'var(--space-1) var(--space-3)', display: 'flex', alignItems: 'center' }}
      >
        <Space>
          <Avatar src={user?.avatarUrl} style={{ backgroundColor: 'var(--color-primary)' }}>
            {user?.fullName ? initials(user.fullName) : 'U'}
          </Avatar>
          {showName && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
              <Text strong style={{ fontSize: 'var(--font-size-small)', lineHeight: 1.2 }}>
                {user?.fullName || t('Utilisateur')}
              </Text>
              <Text type="secondary" style={{ fontSize: 'var(--font-size-caption)', lineHeight: 1.2 }}>
                {user?.globalRole === 'SUPER_ADMIN' ? t('Administrateur') : t('Utilisateur')}
              </Text>
            </div>
          )}
        </Space>
      </Button>
    </Dropdown>
  );
};
