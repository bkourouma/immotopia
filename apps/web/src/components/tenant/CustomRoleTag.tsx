import React from 'react';
import { Tag } from 'antd';
import { t } from '../../i18n/t';

/** Repère discret « Personnalisé » à côté d'un profil créé par l'agence. */
export const CustomRoleTag: React.FC = () => (
  <Tag bordered={false} style={{ marginInlineStart: 8, marginInlineEnd: 0 }}>
    {t('Personnalisé')}
  </Tag>
);
