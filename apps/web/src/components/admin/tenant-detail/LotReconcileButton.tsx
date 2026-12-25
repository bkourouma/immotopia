import React, { useState } from 'react';
import { App, Button } from 'antd';
import { reconcileLots } from '../../../services/subscription-v2-service';
import { t } from '../../../i18n/t';

interface Props {
  tenantId: string;
  buttonStyle?: React.CSSProperties;
  onDone: () => Promise<void>;
}

/** Réconciliation du registre des lots : simulation (`dryRun`) puis, après confirmation, écriture. */
export const LotReconcileButton: React.FC<Props> = ({ tenantId, buttonStyle, onDone }) => {
  const { message, modal } = App.useApp();
  const [busy, setBusy] = useState(false);

  const apply = async () => {
    try {
      const result = await reconcileLots(tenantId, false);
      message.success(
        t('Lots réconciliés : {{added}} ajouté(s), {{removed}} retiré(s)', {
          added: result.added,
          removed: result.removed
        })
      );
      await onDone();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors de la réconciliation des lots'));
    }
  };

  const preview = async () => {
    setBusy(true);
    try {
      const result = await reconcileLots(tenantId, true);
      if (result.added + result.removed + result.reclassified === 0) {
        message.info(t('Le registre des lots est déjà à jour.'));
        return;
      }
      modal.confirm({
        title: t('Réconcilier les activations de lots ?'),
        content: (
          <div>
            <p>
              {t('{{added}} à ajouter, {{removed}} à retirer, {{reclassified}} à reclasser.', {
                added: result.added,
                removed: result.removed,
                reclassified: result.reclassified
              })}
            </p>
            <p>
              {t(
                'Le registre est aligné sur les biens et lots réels de l’agence. Le compteur de lots change, donc aussi les plafonds et un éventuel dépassement facturé.'
              )}
            </p>
          </div>
        ),
        okText: t('Réconcilier'),
        cancelText: t('Annuler'),
        onOk: apply
      });
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors de la réconciliation des lots'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button size="small" loading={busy} style={buttonStyle} onClick={() => void preview()}>
      {t('Réconcilier les lots')}
    </Button>
  );
};
