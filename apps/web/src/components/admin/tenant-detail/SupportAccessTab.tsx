import React, { useCallback, useEffect, useState } from 'react';
import { Alert, App, Button, Input, Modal, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  IMPERSONATION_REASON_MAX,
  IMPERSONATION_REASON_MIN,
  homePathForKind,
  listImpersonationTargets,
  startImpersonation,
  type ImpersonationTarget,
  type ImpersonationTargetKind
} from '../../../services/impersonation-service';
import { listTenantRoles, type TenantRoleSummary } from '../../../services/tenant-role-service';
import { roleDisplayName } from '../../../utils/role-display';
import { StateBlock } from '../../primitives';
import { t } from '../../../i18n/t';

function kindLabel(kind: ImpersonationTargetKind): string {
  switch (kind) {
    case 'MEMBER':
      return t("Membre de l'agence");
    case 'TENANT_CLIENT':
      return t('Locataire');
    case 'OWNER':
      return t('Propriétaire');
    case 'COOWNER':
      return t('Copropriétaire');
    default:
      return kind;
  }
}

/**
 * `roleLabel` de l'API : noms techniques des rôles, triés et joints par « , »
 * (« Tenant Admin »). Chacun est affiché avec le libellé de l'onglet
 * Collaborateurs (`roleDisplayName`) ; un nom inconnu reste tel quel
 * (BUG-2026-11-30-004).
 */
function roleLabelFor(value: string | null, roles: TenantRoleSummary[]): string {
  if (!value) return '—';
  return value
    .split(', ')
    .map(name => {
      const role = roles.find(candidate => candidate.name === name);
      return role ? roleDisplayName(role) : name;
    })
    .join(', ');
}

/**
 * Onglet « Accès support » de la fiche agence (super-admin) : liste les
 * comptes de l'agence et permet de s'y connecter en lecture seule, 30 minutes,
 * avec un motif obligatoire consigné au journal de la plateforme.
 */
export const SupportAccessTab: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const { message } = App.useApp();
  const [targets, setTargets] = useState<ImpersonationTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ImpersonationTarget | null>(null);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTargets(await listImpersonationTargets(tenantId));
    } catch (err: any) {
      setError(err?.response?.data?.message || t('Impossible de charger les comptes de cette agence.'));
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Rôles d'agence, pour traduire la colonne Rôle comme l'onglet Collaborateurs ;
  // un échec laisse les noms techniques.
  const [roles, setRoles] = useState<TenantRoleSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    listTenantRoles(tenantId)
      .then(found => {
        if (!cancelled) setRoles(found);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  const openModal = (target: ImpersonationTarget) => {
    setSelected(target);
    setReason('');
    setTouched(false);
  };

  const trimmed = reason.trim();
  const reasonTooShort = trimmed.length < IMPERSONATION_REASON_MIN;

  const confirm = async () => {
    if (!selected) return;
    setTouched(true);
    if (reasonTooShort) return;
    setSubmitting(true);
    try {
      const result = await startImpersonation({ targetUserId: selected.userId, tenantId, reason: trimmed });
      // Rechargement complet : le serveur a remplacé le cookie de session, tout
      // l'état de l'application (contexte, caches) doit repartir de zéro.
      window.location.assign(homePathForKind(result.target?.kind ?? selected.kind));
    } catch (err: any) {
      message.error(err?.response?.data?.message || t("Impossible d'ouvrir l'accès support."));
      setSubmitting(false);
    }
  };

  const columns: ColumnsType<ImpersonationTarget> = [
    { title: t('Nom'), dataIndex: 'fullName', key: 'fullName', render: (value: string | null) => value || '—' },
    { title: t('E-mail'), dataIndex: 'email', key: 'email' },
    {
      title: t('Type de compte'),
      dataIndex: 'kind',
      key: 'kind',
      render: (kind: ImpersonationTargetKind) => kindLabel(kind)
    },
    {
      title: t('Rôle'),
      dataIndex: 'roleLabel',
      key: 'roleLabel',
      render: (value: string | null) => roleLabelFor(value, roles)
    },
    {
      title: t('Statut'),
      dataIndex: 'isActive',
      key: 'isActive',
      render: (active: boolean) =>
        active ? <Tag color="green">{t('Actif')}</Tag> : <Tag color="default">{t('Inactif')}</Tag>
    },
    {
      title: t('Action'),
      key: 'action',
      render: (_: unknown, target) => {
        const button = (
          <Button size="small" disabled={!target.canImpersonate} onClick={() => openModal(target)}>
            {t('Se connecter en tant que')}
          </Button>
        );
        return !target.canImpersonate && target.reason ? (
          <Tooltip title={target.reason}>
            <span>{button}</span>
          </Tooltip>
        ) : (
          button
        );
      }
    }
  ];

  if (error) {
    return (
      <StateBlock
        variant="error"
        title={t('Accès support indisponible')}
        description={error}
        actions={[{ label: t('Réessayer'), onClick: () => void load(), primary: true }]}
      />
    );
  }

  return (
    <div className="space-y-4">
      <Alert
        type="warning"
        showIcon
        message={t(
          "Connexion en lecture seule au compte d'un utilisateur, pour déboguer. Elle est consignée au journal de la plateforme."
        )}
      />
      <Table<ImpersonationTarget>
        rowKey="userId"
        size="middle"
        loading={loading}
        columns={columns}
        dataSource={targets}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        scroll={{ x: 'max-content' }}
        locale={{ emptyText: t('Aucun compte dans cette agence.') }}
      />
      <Modal
        open={selected !== null}
        title={t('Se connecter en tant que')}
        okText={t('Confirmer')}
        cancelText={t('Annuler')}
        confirmLoading={submitting}
        onOk={() => void confirm()}
        onCancel={() => (submitting ? undefined : setSelected(null))}
        destroyOnClose
      >
        {selected && (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              {t('Compte : {{name}} ({{email}})', { name: selected.fullName || selected.email, email: selected.email })}
            </p>
            <Alert
              type="warning"
              showIcon
              message={t(
                "Vous verrez l'application exactement comme cet utilisateur, en lecture seule, pendant 30 minutes. Cette connexion est consignée au journal de la plateforme."
              )}
            />
            <div>
              <label htmlFor="impersonation-reason" className="block text-sm font-medium text-gray-700">
                {t('Motif')}
              </label>
              <Input.TextArea
                id="impersonation-reason"
                rows={3}
                maxLength={IMPERSONATION_REASON_MAX}
                value={reason}
                onChange={event => setReason(event.target.value)}
                onBlur={() => setTouched(true)}
                status={touched && reasonTooShort ? 'error' : undefined}
                placeholder={t('Pourquoi cet accès est nécessaire (10 caractères minimum)')}
              />
              {touched && reasonTooShort && (
                <p role="alert" className="mt-1 text-sm text-red-600">
                  {t('Le motif doit comporter au moins {{count}} caractères.', { count: IMPERSONATION_REASON_MIN })}
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default SupportAccessTab;
