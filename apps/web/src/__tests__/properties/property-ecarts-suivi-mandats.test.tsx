import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { TenantMandatesDrawer } from '../../components/properties/TenantMandatesDrawer';
import { PropertyQualityScore } from '../../components/properties/PropertyQualityScore';
import { PropertyStatusHistory } from '../../components/properties/PropertyStatusHistory';

/** Lignes wiki 10, 12, 26 : score de qualité, historique des statuts, mandats de l'agence. */

const get = vi.fn();
vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: { get: (...a: unknown[]) => get(...a) }
}));

const reponse = (data: unknown) => ({ data: { success: true, data } });
const rendre = (ui: React.ReactElement) =>
  render(
    <AntApp>
      <MemoryRouter>{ui}</MemoryRouter>
    </AntApp>
  );

beforeEach(() => get.mockReset());

describe('mandats de l’agence', () => {
  it('liste les mandats avec le lien vers l’onglet mandat du bien', async () => {
    get.mockResolvedValue(
      reponse([
        {
          id: 'm1',
          propertyId: 'bien-1',
          startDate: '2026-01-05T00:00:00.000Z',
          isActive: true,
          property: { id: 'bien-1', title: 'Villa Riviera', internalReference: 'REF-1' },
          owner: { id: 'u1', email: 'awa@exemple.test', fullName: 'Awa Konan' }
        }
      ])
    );
    rendre(<TenantMandatesDrawer tenantId="agence-1" open onClose={() => {}} />);

    const lien = await screen.findByRole('link', { name: 'Villa Riviera' });
    expect(lien.getAttribute('href')).toBe('/tenant/agence-1/properties/bien-1?onglet=mandat');
    expect(screen.getByText('Awa Konan')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/tenants/agence-1/mandates');
  });

  it('n’appelle rien tant que le tiroir est fermé', () => {
    rendre(<TenantMandatesDrawer tenantId="agence-1" open={false} onClose={() => {}} />);
    expect(get).not.toHaveBeenCalled();
  });
});

describe('score de qualité', () => {
  it('affiche le score et le recalcule', async () => {
    get.mockResolvedValue(
      reponse({
        score: 72,
        suggestions: ['Ajoutez des photos'],
        breakdown: { requiredFields: 100, media: 40, geolocation: 0, description: 100 }
      })
    );
    rendre(<PropertyQualityScore tenantId="agence-1" propertyId="bien-1" />);

    expect(await screen.findByText('72/100')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Recalculer/ }));
    expect(get).toHaveBeenLastCalledWith('/tenants/agence-1/properties/bien-1/quality?recalculate=true');
  });
});

describe('historique des statuts', () => {
  it('affiche les changements avec leur auteur', async () => {
    get.mockResolvedValue(
      reponse([
        {
          id: 'h1',
          previousStatus: 'DRAFT',
          newStatus: 'AVAILABLE',
          changedBy: { id: 'u1', email: 'a@b.c', fullName: 'Awa Konan' },
          notes: null,
          createdAt: '2026-02-01T10:00:00.000Z'
        }
      ])
    );
    rendre(<PropertyStatusHistory tenantId="agence-1" propertyId="bien-1" />);

    expect(await screen.findByText('Disponible')).toBeTruthy();
    expect(screen.getByText('Awa Konan')).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/tenants/agence-1/properties/bien-1/status/history');
  });
});
