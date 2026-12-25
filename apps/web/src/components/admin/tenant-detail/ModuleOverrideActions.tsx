import React, { useState } from 'react';
import { App, Button, Space } from 'antd';
import { updateTenantModules } from '../../../services/module-service';
import { clearModuleOverride, type ModuleAccess, type ModuleKeyCode } from '../../../services/subscription-v2-service';
import { useConfirmAction } from '../../primitives';
import { t } from '../../../i18n/t';

interface Props {
  tenantId: string;
  moduleKey: ModuleKeyCode;
  moduleLabel: string;
  access: ModuleAccess;
  buttonStyle?: React.CSSProperties;
  onDone: () => Promise<void>;
}

/**
 * Dérogation manuelle d'un module (super-admin). La lecture des modules
 * n'expose pas la provenance (pack ou dérogation) : « Lever la dérogation »
 * reste toujours proposé, et le serveur répond « Aucune dérogation sur ce
 * module. » quand il n'y en a pas.
 */
export const ModuleOverrideActions: React.FC<Props> = ({
  tenantId,
  moduleKey,
  moduleLabel,
  access,
  buttonStyle,
  onDone
}) => {
  const { message } = App.useApp();
  const confirmAction = useConfirmAction();
  const [busy, setBusy] = useState(false);
  const open = access !== 'FULL';

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      message.success(success);
      await onDone();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors de la mise à jour'));
    } finally {
      setBusy(false);
    }
  };

  const force = () =>
    confirmAction({
      title: open
        ? t('Forcer l’ouverture du module « {{value}} » ?', { value: moduleLabel })
        : t('Forcer la fermeture du module « {{value}} » ?', { value: moduleLabel }),
      description: open
        ? t(
            'Dérogation sans date de fin : le module est ouvert quels que soient les packs, jusqu’à ce que vous la leviez. La facturation ne change pas.'
          )
        : t(
            'Dérogation sans date de fin : les données sont conservées, en lecture seule, même si un pack inclut ce module. La facturation ne change pas.'
          ),
      okText: open ? t('Forcer l’ouverture') : t('Forcer la fermeture'),
      danger: !open,
      onConfirm: () =>
        run(
          () => updateTenantModules(tenantId, { modules: [{ moduleKey, enabled: open }] }),
          t('Dérogation enregistrée')
        )
    });

  const lift = () =>
    confirmAction({
      title: t('Lever la dérogation du module « {{value}} » ?', { value: moduleLabel }),
      description: t('Le module suit de nouveau les packs de l’agence : il peut s’ouvrir ou se fermer.'),
      okText: t('Lever la dérogation'),
      onConfirm: () => run(() => clearModuleOverride(tenantId, moduleKey), t('Dérogation levée'))
    });

  return (
    <Space wrap size="small">
      <Button size="small" loading={busy} style={buttonStyle} onClick={force}>
        {open ? t('Forcer l’ouverture') : t('Forcer la fermeture')}
      </Button>
      <Button size="small" type="link" disabled={busy} style={buttonStyle} onClick={lift}>
        {t('Lever la dérogation')}
      </Button>
    </Space>
  );
};
