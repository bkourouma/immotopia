import React, { useCallback, useMemo, useRef } from 'react';
import { RemoteSelect, REMOTE_SELECT_LIMIT } from '../crm/RemoteSelect';
import type { RemoteOption } from '../crm/RemoteSelect';
import { searchEntities } from '../../services/document-generator-service';
import { t } from '../../i18n/t';
import type { EntityOption, EntitySearchParams, EntityStepDef } from '../../types/document-generator';

interface EntityStepFieldProps {
  tenantId: string;
  step: EntityStepDef;
  /** paramètres de filtre déjà calculés (entityFilterParams) */
  filterParams: EntitySearchParams;
  value?: string;
  onChange: (id: string | undefined, option?: EntityOption) => void;
  disabled?: boolean;
  id?: string;
  status?: 'error' | 'warning';
}

/** `RemoteSelect` n'accepte que du texte : libellé et sous-libellé sont composés en une chaîne. */
function composeLabel(option: EntityOption): string {
  return option.sublabel ? `${option.label} — ${option.sublabel}` : option.label;
}

/**
 * Sélecteur recherchable d'une entité (bien, bail, contact…) d'une étape de
 * l'assistant. Les options viennent du serveur, filtrées par la saisie et par
 * les paramètres de l'étape (ex. les baux du bien choisi) ; les options reçues
 * sont mémorisées pour renvoyer l'option complète à `onChange`.
 */
export function EntityStepField({
  tenantId,
  step,
  filterParams,
  value,
  onChange,
  disabled,
  id,
  status
}: EntityStepFieldProps) {
  const known = useRef(new Map<string, EntityOption>());
  // Clé stable : recharge la liste quand le bien parent (ou un filtre) change.
  const reloadKey = useMemo(() => JSON.stringify([step.entity, filterParams]), [step.entity, filterParams]);

  const loadOptions = useCallback(
    async (search: string): Promise<RemoteOption[]> => {
      const items = await searchEntities(tenantId, step.entity, {
        ...filterParams,
        search: search || undefined,
        limit: REMOTE_SELECT_LIMIT
      });
      items.forEach(item => known.current.set(item.id, item));
      return items.map(item => ({ value: item.id, label: composeLabel(item) }));
    },
    // `reloadKey` résume `filterParams` : évite de recréer la fonction à chaque rendu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenantId, step.entity, reloadKey]
  );

  const handleChange = (next: string | undefined) => {
    onChange(next, next ? known.current.get(next) : undefined);
  };

  return (
    <RemoteSelect
      id={id}
      value={value}
      onChange={handleChange}
      loadOptions={loadOptions}
      reloadKey={reloadKey}
      disabled={disabled}
      status={status}
      allowClear={!step.required}
      placeholder={t('Rechercher : {{label}}', { label: step.label })}
      notFoundContent={t('Aucun résultat')}
      style={{ width: '100%' }}
    />
  );
}
