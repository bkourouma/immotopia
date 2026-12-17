import React from 'react';
import { Button, Layout, Space } from 'antd';
import { MenuOutlined } from '@ant-design/icons';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { Breadcrumbs } from './Breadcrumbs';
import { LanguageSwitcher } from './LanguageSwitcher';
import { UserMenu } from './UserMenu';
import { TenantSwitcher } from '../TenantSwitcher';
import { HelpButton } from '../../help/components/HelpButton';
import { useHelp } from '../../help/help-context';
import { t } from '../../i18n/t';

const { Header: AntHeader } = Layout;

/**
 * `<AppHeader>` — en-tête unique de l'application (REFONTE_UI_UX.md §3.6, §4.4).
 *
 * Un élément de l'ancien header a **disparu**, et un autre est revenu :
 *
 *   - le **champ de recherche** n'avait ni `onChange` ni `onSearch`
 *     (`header.tsx:107-112`) : purement décoratif depuis toujours. Le §4.4
 *     tranche — afficher un champ inerte treize semaines de plus contredit le
 *     principe P6 (« rien d'inerte à l'écran »). La recherche globale est
 *     spécifiée au §4.4 et livrée au Lot 3, avec son endpoint.
 *   - le **bouton « FR »** n'ouvrait aucun sélecteur. Il en ouvre un
 *     désormais : `<LanguageSwitcher>` bascule entre français, anglais et
 *     arabe, ce dernier faisant passer toute la coquille en écriture
 *     droite-à-gauche.
 *
 * La place libérée revient au fil d'Ariane, absent du dépôt jusqu'ici.
 */
export interface AppHeaderProps {
  /** Ouvre le drawer de navigation ; absent quand le persona n'en a pas. */
  onOpenNavigation?: () => void;
  /** Actions de la coquille (cloche, messagerie), placées avant le sélecteur d'agence. */
  actions?: React.ReactNode;
}

export const AppHeader: React.FC<AppHeaderProps> = ({ onOpenNavigation, actions }) => {
  const { isDesktop, screens } = useBreakpoint();
  // Sous 576 px (téléphone portrait) : gaps et marges réduits, libellé de langue masqué (le bouton
  // garde son aria-label) — sinon la rangée d'actions dépasse les 375 px et la page défile.
  const compact = screens?.sm === false;
  const help = useHelp();

  return (
    <AntHeader
      role="banner"
      style={{
        position: 'sticky',
        // Collé sous le bandeau d'accès support (0 hors accès).
        top: 'var(--impersonation-banner-h, 0px)',
        zIndex: 'var(--z-header)' as unknown as number,
        height: 64,
        borderBottom: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--surface-card)',
        paddingInline: compact ? 'var(--space-2)' : 'var(--space-4)',
        display: 'flex',
        alignItems: 'center',
        gap: compact ? 'var(--space-2)' : 'var(--space-4)'
      }}
    >
      {!isDesktop && onOpenNavigation && (
        <Button
          type="text"
          aria-label={t('Ouvrir la navigation')}
          icon={<MenuOutlined style={{ fontSize: 20 }} />}
          onClick={onOpenNavigation}
          // 44 px : plancher tactile du §3.2.
          style={{ minWidth: 44, height: 44, flexShrink: 0 }}
        />
      )}

      {/* Le fil d'Ariane occupe la place laissée par le champ de recherche. */}
      <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
        <Breadcrumbs />
      </div>

      <Space size={compact ? 'small' : 'middle'} style={{ flexShrink: 0 }}>
        {actions}
        {/* « ? » de page des écrans sans <PageHeader> : un <PageHeader> qui
            affiche déjà le sien le revendique, la coquille ne le duplique pas. */}
        {help.available && help.pageHelpId && !help.pageHelpClaimed && <HelpButton helpId={help.pageHelpId} />}
        <TenantSwitcher />
        {compact ? (
          <span className="inline-flex [&_.ant-btn>span:not(.ant-btn-icon)]:hidden">
            <LanguageSwitcher />
          </span>
        ) : (
          <LanguageSwitcher />
        )}
        {/* Le nom disparaît sous 992 px : l'avatar suffit à identifier. */}
        <UserMenu showName={isDesktop} />
      </Space>
    </AntHeader>
  );
};
