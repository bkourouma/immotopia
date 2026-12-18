import React, { useMemo, useState } from 'react';
import { Input, Typography } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { StateBlock } from '../primitives/StateBlock';
import { t } from '../../i18n/t';
import type { DocumentCatalog, DocumentTypeDef } from '../../types/document-generator';
import { DocumentTypeCard } from './DocumentTypeCard';

const { Title } = Typography;

export interface DocumentCatalogViewProps {
  catalog: DocumentCatalog;
  onSelect: (type: DocumentTypeDef) => void;
}

const ALL = '__all__';

/** Minuscules sans accents : « Résiliation » et « resiliation » se rejoignent. */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function searchableText(type: DocumentTypeDef): string {
  return normalize([type.label, type.description, ...(type.keywords ?? [])].join(' '));
}

const VISUALLY_HIDDEN: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0
};

const GRID: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))',
  gap: 'var(--space-4)',
  alignItems: 'stretch'
};

interface ChipProps {
  label: string;
  count: number;
  pressed: boolean;
  onClick: () => void;
}

const Chip: React.FC<ChipProps> = ({ label, count, pressed, onClick }) => {
  const empty = count === 0 && !pressed;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={empty}
      onClick={onClick}
      style={{
        flex: '0 0 auto',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: '6px var(--space-3)',
        font: 'inherit',
        fontSize: 'var(--font-size-small)',
        fontWeight: 'var(--font-weight-medium)' as unknown as number,
        whiteSpace: 'nowrap',
        color: pressed ? 'var(--color-primary)' : empty ? 'var(--text-disabled)' : 'var(--text-secondary)',
        background: pressed ? 'var(--color-primary-bg)' : 'var(--surface-card)',
        border: `1px solid ${pressed ? 'var(--color-primary-border)' : 'var(--border-default)'}`,
        borderRadius: 'var(--radius-full)',
        cursor: empty ? 'not-allowed' : 'pointer',
        transition: 'background 120ms ease, border-color 120ms ease'
      }}
    >
      <span>{label}</span>
      <span style={{ fontVariantNumeric: 'tabular-nums', opacity: 0.8 }}>({count})</span>
    </button>
  );
};

/**
 * Catalogue : recherche plein texte en mémoire, filtres par catégorie et
 * grille de cartes. Les libellés de catégorie viennent du serveur (déjà en
 * français) et ne passent donc pas par `t()`.
 */
export const DocumentCatalogView: React.FC<DocumentCatalogViewProps> = ({ catalog, onSelect }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>(ALL);

  // Catégories du serveur, plus celles que seuls les types mentionnent.
  const categories = useMemo(() => {
    const list = catalog.categories.map(c => ({ key: c.key, label: c.label }));
    const known = new Set(list.map(c => c.key));
    for (const type of catalog.types) {
      if (!known.has(type.categoryKey)) {
        known.add(type.categoryKey);
        list.push({ key: type.categoryKey, label: type.categoryKey });
      }
    }
    return list;
  }, [catalog]);

  const labelOf = useMemo(() => new Map(categories.map(c => [c.key, c.label])), [categories]);

  const indexed = useMemo(() => catalog.types.map(type => ({ type, text: searchableText(type) })), [catalog.types]);

  // Résultats de la recherche, toutes catégories confondues : ils alimentent les compteurs.
  const matches = useMemo(() => {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return catalog.types;
    return indexed.filter(({ text }) => words.every(w => text.includes(w))).map(({ type }) => type);
  }, [indexed, catalog.types, query]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const type of matches) map.set(type.categoryKey, (map.get(type.categoryKey) ?? 0) + 1);
    return map;
  }, [matches]);

  const visible = category === ALL ? matches : matches.filter(type => type.categoryKey === category);

  const reset = () => {
    setQuery('');
    setCategory(ALL);
  };

  if (catalog.types.length === 0) {
    return (
      <StateBlock
        variant="empty"
        title={t('Aucun modèle disponible')}
        description={t("Aucun type de document n'est ouvert à votre rôle pour le moment.")}
      />
    );
  }

  const announce =
    visible.length === 0
      ? t('Aucun type de document ne correspond')
      : visible.length === 1
        ? t('1 type de document affiché')
        : t('{{n}} types de document affichés', { n: visible.length });

  const sections =
    category === ALL
      ? categories
          .map(c => ({ ...c, items: visible.filter(type => type.categoryKey === c.key) }))
          .filter(section => section.items.length > 0)
      : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
      <div style={{ maxWidth: 520 }}>
        <Input
          size="large"
          allowClear
          value={query}
          onChange={e => setQuery(e.target.value)}
          prefix={<SearchOutlined style={{ color: 'var(--text-tertiary)' }} aria-hidden="true" />}
          placeholder={t('Rechercher un document (bail, quittance, résiliation…)')}
          aria-label={t('Rechercher un type de document')}
        />
      </div>

      <div
        role="group"
        aria-label={t('Filtrer par catégorie')}
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          gap: 'var(--space-2)',
          overflowX: 'auto',
          paddingBlockEnd: 'var(--space-1)'
        }}
      >
        <Chip label={t('Tous')} count={matches.length} pressed={category === ALL} onClick={() => setCategory(ALL)} />
        {categories.map(c => (
          <Chip
            key={c.key}
            label={c.label}
            count={counts.get(c.key) ?? 0}
            pressed={category === c.key}
            onClick={() => setCategory(c.key)}
          />
        ))}
      </div>

      <div role="status" aria-live="polite" style={VISUALLY_HIDDEN}>
        {announce}
      </div>

      {visible.length === 0 ? (
        <StateBlock
          variant="no-results"
          title={t('Aucun résultat')}
          description={t(
            'Aucun document ne correspond à votre recherche. Essayez un autre mot ou changez de catégorie.'
          )}
          actions={[{ label: t('Effacer les filtres'), onClick: reset, primary: true }]}
        />
      ) : category === ALL ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
          {sections.map(section => (
            <section key={section.key} aria-labelledby={`doc-cat-${section.key}`}>
              <Title
                level={2}
                id={`doc-cat-${section.key}`}
                style={{
                  margin: 0,
                  marginBlockEnd: 'var(--space-3)',
                  fontSize: 'var(--font-size-body)',
                  fontWeight: 'var(--font-weight-semibold)' as unknown as number,
                  color: 'var(--text-secondary)'
                }}
              >
                {section.label}
                <span style={{ marginInlineStart: 'var(--space-2)', color: 'var(--text-tertiary)' }}>
                  {section.items.length}
                </span>
              </Title>
              <div style={GRID}>
                {section.items.map(type => (
                  <DocumentTypeCard
                    key={type.key}
                    type={type}
                    categoryLabel={labelOf.get(type.categoryKey)}
                    onSelect={onSelect}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div style={GRID}>
          {visible.map(type => (
            <DocumentTypeCard
              key={type.key}
              type={type}
              categoryLabel={labelOf.get(type.categoryKey)}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default DocumentCatalogView;
