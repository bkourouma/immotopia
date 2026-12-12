import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AuditResourceCell } from '../../components/audit/AuditResourceCell';
import { getAuditActionLabelFr } from '../../constants/audit-labels';

/**
 * BUG-2026-12-12-003 : pour les actions sur un profil d'utilisateurs, la colonne « Ressource »
 * du journal affiche le nom du profil (`roleName` du détail), pas « Role (id…) ».
 */

describe('Journal d’activité : ressource d’un profil d’utilisateurs', () => {
  it.each(['TENANT_ROLE_CREATED', 'TENANT_ROLE_UPDATED', 'TENANT_ROLE_DELETED'])(
    '%s : le nom du profil est affiché',
    action => {
      expect(getAuditActionLabelFr(action)).not.toBe(action);
      render(
        <AuditResourceCell
          log={{
            resourceType: 'Role',
            resourceId: 'f7346349-aaaa-bbbb-cccc-111111111111',
            details: { roleName: 'Chargé de clientèle' }
          }}
        />
      );
      expect(screen.getByText('Chargé de clientèle')).toBeInTheDocument();
      expect(screen.queryByText(/Role \(/)).not.toBeInTheDocument();
    }
  );

  it('sans nom dans le détail : repli sur « Role (id…) »', () => {
    render(<AuditResourceCell log={{ resourceType: 'Role', resourceId: 'f7346349-aaaa-bbbb', details: {} }} />);
    expect(screen.getByText('Role (f7346349…)')).toBeInTheDocument();
  });

  it('nom vide ou non textuel : repli sur l’affichage actuel', () => {
    render(
      <AuditResourceCell log={{ resourceType: 'Role', resourceId: 'abcdef12-0000', details: { roleName: 42 } }} />
    );
    expect(screen.getByText('Role (abcdef12…)')).toBeInTheDocument();
  });
});
