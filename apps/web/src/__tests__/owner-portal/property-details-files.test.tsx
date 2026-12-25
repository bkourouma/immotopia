import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import PropertyDetails from '../../pages/OwnerPortal/PropertyDetails';
import { ownerPortalService } from '../../services/ownerPortalService';

vi.mock('../../services/ownerPortalService', () => ({
  ownerPortalService: { getPropertyDetails: vi.fn() }
}));

const media = (id: string, fileUrl: string, mediaType = 'PHOTO') => ({
  id,
  fileUrl,
  fileName: `${id}.jpg`,
  mediaType,
  isPrimary: false
});

it('affiche les médias publics, et les documents sans aucun lien', async () => {
  vi.mocked(ownerPortalService.getPropertyDetails).mockResolvedValue({
    data: {
      success: true,
      data: {
        property: {
          id: 'p1',
          title: 'Villa',
          address: 'Rue 1',
          propertyType: 'STUDIO',
          status: 'RENTED',
          transactionModes: [],
          description: '',
          media: [
            media('facade', '/uploads/properties/p1/facade.jpg'),
            media('visite', 'https://visite.example/360', 'TOUR_360'),
            media('secret', '/uploads/properties/p1/documents/secret.jpg')
          ],
          documents: [{ id: 'd1', fileName: 'titre.pdf', documentType: 'TITLE_DEED' }]
        },
        leaseHistory: [],
        revenueStats: { totalReceived: 0, currentMonth: 0, averageMonthly: 0 },
        maintenanceHistory: []
      }
    }
  } as never);

  render(
    <MemoryRouter initialEntries={['/owner/properties/p1?tab=media']}>
      <Routes>
        <Route path="/owner/properties/:id" element={<PropertyDetails />} />
      </Routes>
    </MemoryRouter>
  );

  expect(await screen.findByAltText('facade.jpg')).toHaveAttribute(
    'src',
    expect.stringContaining('/uploads/properties/p1/facade.jpg')
  );
  expect(screen.getByRole('link', { name: 'visite.jpg' })).toHaveAttribute('href', 'https://visite.example/360');
  expect(screen.queryByAltText('secret.jpg')).not.toBeInTheDocument();
  expect(screen.getByText('titre.pdf')).toBeInTheDocument();
  expect(screen.getByText('Titre de propriété')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'titre.pdf' })).not.toBeInTheDocument();
});
