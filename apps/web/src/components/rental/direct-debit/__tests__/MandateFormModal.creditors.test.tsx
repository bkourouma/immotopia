import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { MandateFormModal } from '../MandateFormModal';
import type { CreditorDto } from '../../../../services/direct-debit-service';

vi.mock('../../../../services/direct-debit-service', () => ({
  checkIban: vi.fn(),
  createMandate: vi.fn()
}));
vi.mock('../../../../help', () => ({
  HelpSectionTitle: ({ title }: { title: React.ReactNode }) => <span>{title}</span>
}));

const creditor = (over: Partial<CreditorDto>) =>
  ({ id: 'c-1', label: 'Compte principal', isActive: true, ...over }) as CreditorDto;

function show(creditors: CreditorDto[]) {
  return render(
    <MemoryRouter>
      <AntApp>
        <MandateFormModal
          tenantId="agence-1"
          leaseId="bail-1"
          open
          creditors={creditors}
          debtors={[]}
          onClose={vi.fn()}
          onCreated={vi.fn()}
        />
      </AntApp>
    </MemoryRouter>
  );
}

describe('MandateFormModal, créanciers', () => {
  it('sans créancier actif : message, lien vers les paramètres financiers et bouton désactivé', () => {
    show([creditor({ isActive: false })]);
    expect(screen.getByText(/Aucun créancier actif/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Ouvrir les paramètres financiers' });
    expect(link).toHaveAttribute('href', '/tenant/agence-1/settings/finance');
    expect(screen.getByRole('button', { name: 'Créer le mandat de prélèvement' })).toBeDisabled();
  });

  it('avec un créancier actif : pas de message, créancier présélectionné, bouton actif', () => {
    show([creditor({}), creditor({ id: 'c-2', label: 'Compte inactif', isActive: false })]);
    expect(screen.queryByText(/Aucun créancier actif/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Ouvrir les paramètres financiers' })).toBeNull();
    expect(screen.getByText('Compte principal')).toBeInTheDocument();
    expect(screen.queryByText('Compte inactif')).toBeNull();
    expect(screen.getByRole('button', { name: 'Créer le mandat de prélèvement' })).toBeEnabled();
  });
});
