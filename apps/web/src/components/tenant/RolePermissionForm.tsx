import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Checkbox, Form, Input, Select, Space, Typography } from 'antd';
import { ConfirmAction } from '../primitives';
import { RolePermissionPicker, PickerPermission } from './RolePermissionPicker';
import { detailKey, queryKey } from '../../lib/query-keys';
import {
  TenantRoleDetail,
  TenantRoleSummary,
  createTenantRole,
  deleteTenantRole,
  getTenantRole,
  getTenantRoleCapabilities,
  updateTenantRole
} from '../../services/tenant-role-service';
import { getPermissionLabelFr } from '../../constants/permissions-labels';
import { roleDisplayDescription, roleDisplayName } from '../../utils/role-display';
import { t } from '../../i18n/t';

const { Text } = Typography;

export const NAME_MIN = 2;
export const NAME_MAX = 60;
export const DESCRIPTION_MAX = 500;

export interface RoleFormInitial {
  name: string;
  description: string;
  keys: Set<string>;
  /** Droits du modèle absents du catalogue attribuable, ignorés. */
  ignored: number;
}

/** Valeurs de départ d'un profil créé à partir d'un autre (copie). */
export function initialFromSource(source: TenantRoleDetail, catalogKeys: ReadonlySet<string>): RoleFormInitial {
  const keys = source.permissionKeys.filter(key => catalogKeys.has(key));
  return {
    name: t('Copie de {{name}}', { name: roleDisplayName(source) }).slice(0, NAME_MAX),
    description: roleDisplayDescription(source).slice(0, DESCRIPTION_MAX),
    keys: new Set(keys),
    ignored: source.permissionKeys.length - keys.length
  };
}

export interface RolePermissionFormProps {
  tenantId: string;
  /** `create` : nouveau profil ; `edit` : profil personnalisé ; `view` : profil standard. */
  mode: 'create' | 'edit' | 'view';
  role?: TenantRoleDetail;
  items: PickerPermission[];
  /** Droits du profil sortis du catalogue attribuable : affichés à part, jamais envoyés. */
  retiredKeys?: string[];
  catalogKeys: ReadonlySet<string>;
  standards: TenantRoleSummary[];
  initial: RoleFormInitial;
  /** Profil standard présélectionné (duplication depuis un standard). */
  initialSourceId?: string;
}

interface ServerFieldError {
  field?: string;
  message?: string;
}

function serverMessage(err: unknown, fallback: string): { status?: number; text: string; details: ServerFieldError[] } {
  const response = (err as { response?: { status?: number; data?: { message?: string; errors?: ServerFieldError[] } } })
    ?.response;
  const errors = response?.data?.errors;
  return {
    status: response?.status,
    text: response?.data?.message || fallback,
    details: Array.isArray(errors) ? errors : []
  };
}

/** Motifs distincts non vides, dans l'ordre reçu, joints par un espace. */
function joinReasons(details: ServerFieldError[]): string {
  return [...new Set(details.map(detail => detail.message?.trim()).filter(Boolean))].join(' ');
}

const RetiredPermissions: React.FC<{ keys: string[] }> = ({ keys }) => (
  <div style={{ marginTop: 12 }}>
    {keys.map(key => (
      <Checkbox key={key} checked={false} disabled style={{ display: 'flex', marginInlineStart: 0 }}>
        <span>{getPermissionLabelFr(key).label}</span>{' '}
        <Text type="secondary" code style={{ fontSize: 11 }}>
          {key}
        </Text>
        <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
          {t("Ce droit n'est plus attribuable.")}
        </Text>
      </Checkbox>
    ))}
  </div>
);

const StandardNotice: React.FC<{ tenantId: string; roleId: string }> = ({ tenantId, roleId }) => {
  const navigate = useNavigate();
  return (
    <Alert
      type="info"
      showIcon
      message={t('Les profils standards ne sont pas modifiables. Vous pouvez en créer un à partir de celui-ci.')}
      action={
        <Button
          size="small"
          onClick={() => navigate(`/tenant/${tenantId}/roles/new?from=${encodeURIComponent(roleId)}`)}
        >
          {t('Créer un profil à partir de celui-ci')}
        </Button>
      }
    />
  );
};

export const RolePermissionForm: React.FC<RolePermissionFormProps> = props => {
  const { tenantId, mode, role, items, retiredKeys = [], catalogKeys, standards, initial, initialSourceId } = props;
  const readOnly = mode === 'view';
  const navigate = useNavigate();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [selected, setSelected] = useState<Set<string>>(initial.keys);
  const [ignored, setIgnored] = useState(initial.ignored);
  const [sourceId, setSourceId] = useState<string | undefined>(initialSourceId);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Lecture du détail d'un profil standard choisi : la sélection n'est remplacée qu'à l'arrivée des droits.
  const [loadingSource, setLoadingSource] = useState(false);
  const pickRequest = useRef(0);

  const trimmed = name.trim();
  const nameValid = trimmed.length >= NAME_MIN && trimmed.length <= NAME_MAX;
  // Jamais une clé hors catalogue attribuable dans le corps envoyé, quelle que soit la façon dont elle est arrivée.
  const sendable = [...selected].filter(key => catalogKeys.has(key));
  const canSave = nameValid && sendable.length > 0 && !saving && !loadingSource;
  const listPath = `/tenant/${tenantId}/roles`;

  const refreshAndLeave = async (text: string) => {
    await queryClient.invalidateQueries({ queryKey: queryKey('tenant-roles', tenantId) });
    await queryClient.invalidateQueries({ queryKey: queryKey('tenant-roles-capabilities', tenantId) });
    if (role) await queryClient.invalidateQueries({ queryKey: detailKey('tenant-roles', tenantId, role.id) });
    message.success(text);
    navigate(listPath);
  };

  /**
   * Le serveur répond 409 à un nom déjà pris comme à un plafond de profils atteint ; son message,
   * traduit dans la langue de la requête, ne sert jamais à les distinguer. À la création, on relit
   * donc les capacités de l'agence : plafond atteint (ou relecture impossible) → bandeau, sinon
   * champ « Nom ». À la modification, le plafond ne s'applique pas : toujours le champ « Nom ».
   */
  const capacityReached = async (): Promise<boolean> => {
    try {
      // Lecture directe : passer par le cache ferait basculer l'éditeur sur son écran « plafond »
      // et ferait disparaître ce formulaire avec son message. La clé est seulement marquée périmée.
      const caps = await getTenantRoleCapabilities(tenantId);
      void queryClient.invalidateQueries({
        queryKey: queryKey('tenant-roles-capabilities', tenantId),
        refetchType: 'none'
      });
      return caps.customRoleCount >= caps.maxCustomRoles;
    } catch {
      return true;
    }
  };

  const fail = async (err: unknown, fallback: string) => {
    const { status, text, details } = serverMessage(err, fallback);
    if (status === 409 && (role || !(await capacityReached()))) {
      setNameError(text);
      return;
    }
    // 400 de validation : motif du nom sous le champ, autres motifs dans le bandeau.
    const forName = status === 400 ? joinReasons(details.filter(detail => detail.field === 'name')) : '';
    const others = status === 400 ? joinReasons(details.filter(detail => detail.field !== 'name')) : '';
    if (forName) setNameError(forName);
    setError(forName || others ? others || null : text);
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    setNameError(null);
    const input = { name: trimmed, description: description.trim() || null, permissionKeys: sendable };
    try {
      if (role) await updateTenantRole(tenantId, role.id, input);
      else await createTenantRole(tenantId, input);
      await refreshAndLeave(role ? t('Profil mis à jour') : t('Profil créé'));
    } catch (err) {
      await fail(err, t("Impossible d'enregistrer ce profil."));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!role) return;
    setError(null);
    try {
      await deleteTenantRole(tenantId, role.id);
      await refreshAndLeave(t('Profil supprimé'));
    } catch (err) {
      setError(serverMessage(err, t('Impossible de supprimer ce profil.')).text);
    }
  };

  const pickStandard = async (id?: string) => {
    const request = ++pickRequest.current;
    if (!id) {
      setSourceId(undefined);
      setIgnored(0);
      setLoadingSource(false);
      return;
    }
    const previous = sourceId;
    setSourceId(id);
    setLoadingSource(true);
    try {
      const source = await queryClient.fetchQuery({
        queryKey: detailKey('tenant-roles', tenantId, id),
        queryFn: () => getTenantRole(tenantId, id)
      });
      if (request !== pickRequest.current) return; // un choix plus récent a pris le relais
      const keys = source.permissionKeys.filter(key => catalogKeys.has(key));
      setSelected(new Set(keys));
      setIgnored(source.permissionKeys.length - keys.length);
      setLoadingSource(false);
    } catch (err) {
      if (request !== pickRequest.current) return;
      setSourceId(previous); // la sélection précédente est conservée, avec son modèle
      setLoadingSource(false);
      setError(serverMessage(err, t('Impossible de charger ce profil.')).text);
    }
  };

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      {readOnly && role && <StandardNotice tenantId={tenantId} roleId={role.id} />}
      {error && <Alert type="error" showIcon message={error} closable onClose={() => setError(null)} />}
      <Form layout="vertical" onFinish={save}>
        <Form.Item
          label={t('Nom du profil')}
          htmlFor="role-name"
          required={!readOnly}
          validateStatus={nameError ? 'error' : undefined}
          help={nameError ?? undefined}
        >
          <Input
            id="role-name"
            value={name}
            disabled={readOnly}
            maxLength={NAME_MAX}
            showCount
            onChange={event => {
              setName(event.target.value);
              setNameError(null);
            }}
          />
        </Form.Item>
        <Form.Item label={t('Description')} htmlFor="role-description">
          <Input.TextArea
            id="role-description"
            value={description}
            disabled={readOnly}
            maxLength={DESCRIPTION_MAX}
            showCount
            autoSize={{ minRows: 2, maxRows: 5 }}
            onChange={event => setDescription(event.target.value)}
          />
        </Form.Item>
        {mode === 'create' && (
          <Form.Item label={t('Partir d’un profil standard')} htmlFor="role-source">
            <Select
              id="role-source"
              allowClear
              value={sourceId}
              loading={loadingSource}
              disabled={loadingSource}
              placeholder={t('Aucun, partir de zéro')}
              options={standards
                .filter(standard => !standard.isCustom)
                .map(standard => ({ value: standard.id, label: roleDisplayName(standard) }))}
              onChange={value => pickStandard(value)}
              onClear={() => pickStandard(undefined)}
            />
          </Form.Item>
        )}
        {ignored > 0 && (
          <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
            {t('{{n}} droit(s) du modèle ne sont pas attribuables par une agence et ont été ignorés.', { n: ignored })}
          </Text>
        )}
        <Form.Item label={t('Droits')} required={!readOnly}>
          <RolePermissionPicker
            items={items}
            selected={selected}
            onChange={setSelected}
            disabled={readOnly || loadingSource}
          />
          {retiredKeys.length > 0 && <RetiredPermissions keys={retiredKeys} />}
        </Form.Item>
        {!readOnly && (
          <Space wrap>
            <Button type="primary" htmlType="submit" loading={saving} disabled={!canSave}>
              {t('Enregistrer')}
            </Button>
            <Button onClick={() => navigate(listPath)}>{t('Annuler')}</Button>
            {role && (
              <ConfirmAction
                danger
                title={t('Supprimer le profil « {{name}} » ?', { name: role.name })}
                okText={t('Supprimer')}
                onConfirm={remove}
              >
                <Button danger>{t('Supprimer ce profil')}</Button>
              </ConfirmAction>
            )}
            {!canSave && !saving && (
              <Text type="secondary">{t('Un nom (2 caractères au moins) et au moins un droit sont requis.')}</Text>
            )}
          </Space>
        )}
      </Form>
    </Space>
  );
};
