import React from 'react';
import {
  AuditOutlined,
  BankOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  KeyOutlined,
  ShopOutlined,
  ToolOutlined,
  WalletOutlined
} from '@ant-design/icons';
import type { DocumentTypeDef } from '../../types/document-generator';

/**
 * Habillage visuel des catégories du Générateur de documents.
 *
 * Le serveur décrit les catégories (clé + libellé) ; le front ne connaît que
 * leur apparence. Une clé inconnue — catégorie ajoutée côté API — retombe sur
 * une icône et une teinte neutres : l'écran ne casse jamais.
 */

export interface CategoryTone {
  /** Couleur de l'icône (texte : contraste AA). */
  color: string;
  /** Fond doux de la pastille. */
  background: string;
}

const NEUTRAL: CategoryTone = { color: 'var(--text-secondary)', background: 'var(--surface-sunken)' };
const PRIMARY: CategoryTone = { color: 'var(--color-primary)', background: 'var(--color-primary-bg)' };
const ACCENT: CategoryTone = { color: 'var(--color-accent-strong)', background: 'var(--color-accent-bg)' };
const SUCCESS: CategoryTone = { color: 'var(--color-success-text)', background: 'var(--color-success-bg)' };
const WARNING: CategoryTone = { color: 'var(--color-warning-text)', background: 'var(--color-warning-bg)' };

const META: Record<string, { icon: React.ReactNode; tone: CategoryTone }> = {
  locatif: { icon: <KeyOutlined />, tone: PRIMARY },
  syndic: { icon: <BankOutlined />, tone: ACCENT },
  vente: { icon: <ShopOutlined />, tone: SUCCESS },
  gestion: { icon: <FolderOpenOutlined />, tone: NEUTRAL },
  travaux: { icon: <ToolOutlined />, tone: WARNING },
  administratif: { icon: <FileTextOutlined />, tone: NEUTRAL },
  financier: { icon: <WalletOutlined />, tone: SUCCESS },
  juridique: { icon: <AuditOutlined />, tone: PRIMARY }
};

/** Icône d'une catégorie ; icône « document » générique pour une clé inconnue. */
export function categoryIcon(categoryKey: string): React.ReactNode {
  return META[categoryKey]?.icon ?? <FileTextOutlined />;
}

/** Teinte douce d'une catégorie ; neutre pour une clé inconnue. */
export function categoryTone(categoryKey: string): CategoryTone {
  return META[categoryKey]?.tone ?? NEUTRAL;
}

/** Icône d'un type de document : celle de sa catégorie. */
export function typeIcon(type: Pick<DocumentTypeDef, 'categoryKey'>): React.ReactNode {
  return categoryIcon(type.categoryKey);
}
