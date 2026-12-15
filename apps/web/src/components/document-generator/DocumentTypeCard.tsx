import React, { useState } from 'react';
import { Tag } from 'antd';
import { t } from '../../i18n/t';
import type { DocumentTypeDef } from '../../types/document-generator';
import { categoryTone, typeIcon } from './category-meta';

export interface DocumentTypeCardProps {
  type: DocumentTypeDef;
  /** Libellé de la catégorie (fourni par le serveur, jamais traduit ici). */
  categoryLabel?: string;
  onSelect: (type: DocumentTypeDef) => void;
}

const CLAMP = (lines: number): React.CSSProperties => ({
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: lines,
  overflow: 'hidden',
  overflowWrap: 'anywhere'
});

/**
 * Carte d'un type de document. Un vrai `<button>` : clavier (Entrée, Espace),
 * focus visible natif et lecteur d'écran sans rôle ajouté à la main.
 */
export const DocumentTypeCard: React.FC<DocumentTypeCardProps> = ({ type, categoryLabel, onSelect }) => {
  const [hover, setHover] = useState(false);
  const tone = categoryTone(type.categoryKey);

  return (
    <button
      type="button"
      onClick={() => onSelect(type)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-label={t('Créer le document : {{label}}', { label: type.label })}
      data-testid={`document-type-${type.key}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        gap: 'var(--space-3)',
        width: '100%',
        height: '100%',
        padding: 'var(--space-4)',
        textAlign: 'start',
        font: 'inherit',
        color: 'var(--text-primary)',
        background: 'var(--surface-card)',
        border: `1px solid ${hover ? 'var(--color-primary-border)' : 'var(--border-default)'}`,
        borderRadius: 'var(--radius-lg)',
        boxShadow: hover ? 'var(--shadow-md)' : 'var(--shadow-xs)',
        transform: hover ? 'translateY(-1px)' : 'none',
        cursor: 'pointer',
        transition: 'box-shadow 160ms ease, border-color 160ms ease, transform 160ms ease'
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
        <span
          aria-hidden="true"
          style={{
            flex: '0 0 auto',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 40,
            height: 40,
            fontSize: 20,
            color: tone.color,
            background: tone.background,
            borderRadius: 'var(--radius-md)'
          }}
        >
          {typeIcon(type)}
        </span>
        <span
          style={{
            ...CLAMP(2),
            minWidth: 0,
            fontSize: 15,
            fontWeight: 'var(--font-weight-semibold)' as unknown as number,
            lineHeight: 1.35
          }}
        >
          {type.label}
        </span>
      </span>

      <span
        style={{
          ...CLAMP(3),
          color: 'var(--text-secondary)',
          fontSize: 'var(--font-size-small)',
          lineHeight: 1.5
        }}
      >
        {type.description}
      </span>

      <span
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 'var(--space-2)',
          marginBlockStart: 'auto'
        }}
      >
        {categoryLabel && (
          <span style={{ color: 'var(--text-tertiary)', fontSize: 'var(--font-size-caption)' }}>{categoryLabel}</span>
        )}
        <span style={{ display: 'inline-flex', gap: 'var(--space-1)', marginInlineStart: 'auto' }}>
          {type.formats.map(format => (
            <Tag key={format} bordered={false} style={{ margin: 0, fontSize: 11, lineHeight: '18px' }}>
              {format.toUpperCase()}
            </Tag>
          ))}
        </span>
      </span>
    </button>
  );
};

export default DocumentTypeCard;
