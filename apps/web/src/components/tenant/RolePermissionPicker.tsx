import React, { useMemo, useState } from 'react';
import { Checkbox, Collapse, Empty, Input, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { getPermissionGroupLabelFr, getPermissionLabelFr } from '../../constants/permissions-labels';
import { t } from '../../i18n/t';

const { Text } = Typography;

/** Un droit proposé : clé technique + description de l'API (repli du libellé). */
export interface PickerPermission {
  key: string;
  description: string | null;
}

export interface RolePermissionPickerProps {
  items: PickerPermission[];
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  disabled?: boolean;
}

interface PermissionGroup {
  prefix: string;
  label: string;
  items: PickerPermission[];
}

/** Préfixe de clé = groupe (même règle que l'écran des rôles de la plateforme). */
export function permissionPrefix(key: string): string {
  return key.split('_')[0];
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function matches(item: PickerPermission, needle: string): boolean {
  if (!needle) return true;
  const { label, description } = getPermissionLabelFr(item.key, item.description);
  return normalize(`${label} ${description} ${item.key}`).includes(needle);
}

function buildGroups(items: PickerPermission[]): PermissionGroup[] {
  const byPrefix = new Map<string, PermissionGroup>();
  for (const item of items) {
    const prefix = permissionPrefix(item.key);
    const group = byPrefix.get(prefix) ?? { prefix, label: getPermissionGroupLabelFr(prefix), items: [] };
    group.items.push(item);
    byPrefix.set(prefix, group);
  }
  return [...byPrefix.values()];
}

export function selectedCountLabel(count: number, total: number): string {
  return count <= 1
    ? t('{{n}} droit sélectionné sur {{m}}', { n: count, m: total })
    : t('{{n}} droits sélectionnés sur {{m}}', { n: count, m: total });
}

const PermissionRow: React.FC<{
  item: PickerPermission;
  checked: boolean;
  disabled: boolean;
  onToggle: (key: string, checked: boolean) => void;
}> = ({ item, checked, disabled, onToggle }) => {
  const { label, description } = getPermissionLabelFr(item.key, item.description);
  return (
    <Checkbox
      checked={checked}
      disabled={disabled}
      onChange={event => onToggle(item.key, event.target.checked)}
      style={{ display: 'flex', alignItems: 'flex-start', marginInlineStart: 0, paddingBlock: 6 }}
    >
      <span style={{ display: 'block' }}>{label}</span>
      <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
        {description}
      </Text>
      <Text type="secondary" code style={{ fontSize: 11 }}>
        {item.key}
      </Text>
    </Checkbox>
  );
};

const GroupHeader: React.FC<{
  group: PermissionGroup;
  visible: PickerPermission[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggleAll: (keys: string[], checked: boolean) => void;
}> = ({ group, visible, selected, disabled, onToggleAll }) => {
  const visibleKeys = visible.map(item => item.key);
  const visibleChecked = visibleKeys.filter(key => selected.has(key)).length;
  const groupChecked = group.items.filter(item => selected.has(item.key)).length;
  const all = visibleKeys.length > 0 && visibleChecked === visibleKeys.length;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      {/* Le clic sur la case ne doit ni replier ni déplier le groupe. */}
      <span onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} role="presentation">
        <Checkbox
          checked={all}
          indeterminate={visibleChecked > 0 && !all}
          disabled={disabled}
          aria-label={t('Tout cocher : {{group}}', { group: group.label })}
          onChange={event => onToggleAll(visibleKeys, event.target.checked)}
        />
      </span>
      <strong>{group.label}</strong>
      <Text type="secondary">{t('{{n}} sur {{m}}', { n: groupChecked, m: group.items.length })}</Text>
    </span>
  );
};

export const RolePermissionPicker: React.FC<RolePermissionPickerProps> = ({
  items,
  selected,
  onChange,
  disabled = false
}) => {
  const [query, setQuery] = useState('');
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  const needle = normalize(query.trim());
  const groups = useMemo(() => buildGroups(items), [items]);
  const visibleGroups = groups
    .map(group => ({ group, visible: group.items.filter(item => matches(item, needle)) }))
    .filter(entry => entry.visible.length > 0);

  const toggleKeys = (keys: string[], checked: boolean) => {
    const next = new Set(selected);
    keys.forEach(key => (checked ? next.add(key) : next.delete(key)));
    onChange(next);
  };

  const collapseItems = visibleGroups.map(({ group, visible }) => ({
    key: group.prefix,
    label: (
      <GroupHeader group={group} visible={visible} selected={selected} disabled={disabled} onToggleAll={toggleKeys} />
    ),
    children: visible.map(item => (
      <PermissionRow
        key={item.key}
        item={item}
        checked={selected.has(item.key)}
        disabled={disabled}
        onToggle={(key, checked) => toggleKeys([key], checked)}
      />
    ))
  }));

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 12 }}>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={t('Rechercher un droit')}
          aria-label={t('Rechercher un droit')}
          value={query}
          onChange={event => setQuery(event.target.value)}
          style={{ maxWidth: 360 }}
        />
        <Text type="secondary" role="status">
          {selectedCountLabel(selected.size, items.length)}
        </Text>
      </div>
      {collapseItems.length === 0 ? (
        <Empty description={t('Aucun droit ne correspond à cette recherche.')} />
      ) : (
        <Collapse
          items={collapseItems}
          activeKey={needle ? visibleGroups.map(entry => entry.group.prefix) : openKeys}
          onChange={keys => setOpenKeys(Array.isArray(keys) ? keys : [keys])}
        />
      )}
    </div>
  );
};
