import React, { useContext } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import AuthContext from '../../context/AuthContext';
import { PageHeader, SkeletonDetail, StateBlock } from '../../components/primitives';
import { CustomRolesLockedNotice } from '../../components/tenant/CustomRolesLockedNotice';
import { RolePermissionForm, initialFromSource } from '../../components/tenant/RolePermissionForm';
import type { PickerPermission } from '../../components/tenant/RolePermissionPicker';
import { detailKey, queryKey, STALE_TIME } from '../../lib/query-keys';
import {
  getTenantRole,
  getTenantRoleCapabilities,
  listAssignablePermissions,
  listTenantRoles,
  TenantRoleDetail
} from '../../services/tenant-role-service';
import { roleDisplayDescription, roleDisplayName } from '../../utils/role-display';
import { t } from '../../i18n/t';

const MANAGE = 'TENANT_ROLES_MANAGE';

function errorInfo(err: unknown): { status?: number; text: string } {
  const response = (err as { response?: { status?: number; data?: { message?: string } } })?.response;
  return { status: response?.status, text: response?.data?.message || t('Impossible de charger ce profil.') };
}

/** Catalogue attribuable + droits portés hors catalogue (profil standard), sans doublon. */
function buildItems(catalog: PickerPermission[], role?: TenantRoleDetail): PickerPermission[] {
  if (!role) return catalog;
  const known = new Set(catalog.map(item => item.key));
  const extras = role.permissionKeys.filter(key => !known.has(key)).map(key => ({ key, description: null }));
  return [...catalog, ...extras];
}

export const TenantRoleEditor: React.FC = () => {
  const { tenantId = '', roleId } = useParams<{ tenantId: string; roleId?: string }>();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const auth = useContext(AuthContext);
  const allowed = Boolean(auth?.hasPermission?.(tenantId, MANAGE));
  const from = roleId ? null : search.get('from');
  const listPath = `/tenant/${tenantId}/roles`;

  // Capacités de pack : en échec, aucun verrou n'est inventé (l'API reste juge).
  const capsQuery = useQuery({
    queryKey: queryKey('tenant-roles-capabilities', tenantId),
    queryFn: () => getTenantRoleCapabilities(tenantId),
    enabled: allowed,
    staleTime: STALE_TIME.list,
    retry: false
  });
  const caps = capsQuery.data;
  const locked = caps?.customRolesAvailable === false;
  const atLimit = caps?.customRolesAvailable === true && caps.customRoleCount >= caps.maxCustomRoles;

  const roleQuery = useQuery({
    queryKey: detailKey('tenant-roles', tenantId, roleId ?? ''),
    queryFn: () => getTenantRole(tenantId, roleId as string),
    enabled: allowed && Boolean(roleId)
  });
  const role = roleQuery.data;
  // Création bloquée, ou profil personnalisé figé : le formulaire et son catalogue ne servent à rien.
  const lockedEditor = locked && (!roleId || role?.isCustom === true);
  const limitReached = !roleId && atLimit;
  const formUseful = !lockedEditor && !limitReached && !(locked && roleId && !role);
  const catalogQuery = useQuery({
    queryKey: queryKey('tenant-role-permissions', tenantId),
    queryFn: () => listAssignablePermissions(tenantId),
    enabled: allowed && !capsQuery.isLoading && formUseful
  });
  const fromQuery = useQuery({
    queryKey: detailKey('tenant-roles', tenantId, from ?? ''),
    queryFn: () => getTenantRole(tenantId, from as string),
    enabled: allowed && Boolean(from) && formUseful
  });
  const standardsQuery = useQuery({
    queryKey: queryKey('tenant-roles', tenantId),
    queryFn: () => listTenantRoles(tenantId),
    enabled: allowed && !roleId && formUseful
  });

  const title = roleId ? (role ? roleDisplayName(role) : t("Profil d'accès")) : t('Nouveau profil');
  const header = (
    <>
      <div style={{ marginBlockEnd: 8 }}>
        <Button
          type="text"
          icon={<ArrowLeftOutlined />}
          onClick={() => navigate(listPath)}
          aria-label={t('Retour aux profils')}
          title={t('Retour aux profils')}
          style={{ flexShrink: 0, minWidth: 44, minHeight: 44, paddingInline: 12 }}
        />
      </div>
      <PageHeader
        title={title}
        subtitle={role && !role.isCustom ? roleDisplayDescription(role) : undefined}
        breadcrumbs={[{ label: t("Profils d'utilisateurs"), to: listPath }, { label: title }]}
      />
    </>
  );

  if (!allowed) return <StateBlock variant="forbidden" />;

  const failed = [catalogQuery, roleQuery, fromQuery].find(query => query.isError);
  if (failed) {
    const { status, text } = errorInfo(failed.error);
    const retry = () => failed.refetch();
    return (
      <>
        {header}
        {status === 404 ? (
          <StateBlock
            variant="error"
            title={t('Profil introuvable')}
            description={text}
            actions={[{ label: t('Retour aux profils'), onClick: () => navigate(listPath), primary: true }]}
          />
        ) : (
          <StateBlock variant="error" description={text} onRetry={retry} />
        )}
      </>
    );
  }

  if (capsQuery.isLoading || (locked && roleId && !role)) {
    return (
      <>
        {header}
        <SkeletonDetail />
      </>
    );
  }
  if (lockedEditor || limitReached) {
    return (
      <>
        {header}
        {lockedEditor ? (
          <CustomRolesLockedNotice tenantId={tenantId} packs={caps?.includedInPacks ?? []} />
        ) : (
          <StateBlock variant="empty" title={t('Nombre maximal de profils atteint.')} />
        )}
        <Button onClick={() => navigate(listPath)}>{t('Retour aux profils')}</Button>
      </>
    );
  }

  const source = roleId ? role : from ? fromQuery.data : undefined;
  const waiting =
    !catalogQuery.data || (roleId ? !role : from ? !source : false) || (!roleId && standardsQuery.isLoading);
  if (waiting)
    return (
      <>
        {header}
        <SkeletonDetail />
      </>
    );

  const catalog = catalogQuery.data ?? [];
  const catalogKeys = new Set(catalog.map(item => item.key));
  const blank = { name: '', description: '', keys: new Set<string>(), ignored: 0 };
  // Profil personnalisé : un droit sorti du catalogue n'est plus cochable ni envoyé, il est listé à part.
  const editable = Boolean(roleId && role?.isCustom);
  const retiredKeys = editable && role ? role.permissionKeys.filter(key => !catalogKeys.has(key)) : [];
  const initial = !source
    ? blank
    : roleId
      ? {
          name: roleDisplayName(source),
          description: roleDisplayDescription(source),
          keys: new Set(editable ? source.permissionKeys.filter(key => catalogKeys.has(key)) : source.permissionKeys),
          ignored: 0
        }
      : initialFromSource(source, catalogKeys);
  const standards = standardsQuery.data ?? [];
  const mode = !roleId ? 'create' : role?.isCustom ? 'edit' : 'view';

  return (
    <>
      {header}
      <RolePermissionForm
        // Un profil ouvert (`role:x`) et une copie de ce même profil (`from:x`) partagent le même élément de
        // route : sans cette distinction React garde l'état du premier (droits hors catalogue, nom sans « Copie de »).
        key={roleId ? `role:${roleId}` : from ? `from:${from}` : 'new'}
        tenantId={tenantId}
        mode={mode}
        role={roleId ? role : undefined}
        items={buildItems(catalog, roleId && !editable ? role : undefined)}
        retiredKeys={retiredKeys}
        catalogKeys={catalogKeys}
        standards={standards}
        initial={initial}
        initialSourceId={from && standards.some(s => s.id === from && !s.isCustom) ? from : undefined}
      />
    </>
  );
};
