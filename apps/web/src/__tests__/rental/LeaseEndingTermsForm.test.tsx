import React, { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LeaseEndingTermsForm } from '../../components/rental/lease-endings/LeaseEndingTermsForm';
import { computeDurationMonths, warningText } from '../../components/rental/lease-endings/lease-ending-labels';
import type { UpdateLeaseEndingTermsInput } from '../../services/lease-endings-service';

function Wrapper(props: { initial: UpdateLeaseEndingTermsInput; onChange?: (v: UpdateLeaseEndingTermsInput) => void }) {
  const [value, setValue] = useState(props.initial);
  return (
    <LeaseEndingTermsForm
      value={value}
      onChange={v => {
        setValue(v);
        props.onChange?.(v);
      }}
      warnings={[
        {
          code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
          legalRef: 'CCH art. 440',
          params: { party: 'tenant', months: 1, minimumMonths: 3 }
        },
        { code: 'AUTRE_CODE', legalRef: null, params: {} }
      ]}
      effectiveLandlordNoticeMonths={3}
      effectiveTenantNoticeMonths={3}
    />
  );
}

describe('computeDurationMonths', () => {
  it('compte les mois entiers jusqu’au lendemain de la fin', () => {
    expect(computeDurationMonths('2026-01-01', '2026-12-31')).toBe(12);
    expect(computeDurationMonths('2026-01-15', '2027-01-14')).toBe(12);
    expect(computeDurationMonths('2026-01-01', null)).toBeNull();
  });
});

describe('LeaseEndingTermsForm', () => {
  it('cite l’article du minimum légal et garde un texte pour un code inconnu', () => {
    render(<Wrapper initial={{ leaseType: 'HABITATION' }} />);
    expect(screen.getByText(/Le préavis du locataire \(1 mois\).*3 mois \(CCH art\. 440\)/)).toBeInTheDocument();
    expect(screen.getByText('Avertissement AUTRE_CODE.')).toBeInTheDocument();
    expect(warningText({ code: 'X', legalRef: 'art. 1', params: {} })).toContain('X');
  });

  it('affiche les valeurs et l’indication des préavis par défaut', () => {
    render(<Wrapper initial={{ leaseType: 'HABITATION', durationMonths: 12, tenantNoticeMonths: null }} />);
    expect(screen.getByLabelText('Durée (mois)')).toHaveValue('12');
    expect(screen.getByLabelText('Préavis du locataire (mois)')).toHaveAttribute(
      'placeholder',
      '3 (valeur par défaut)'
    );
  });

  it('avertit en professionnel si la reconduction est sous 36 mois, sans bloquer', () => {
    const onChange = vi.fn();
    render(<Wrapper initial={{ leaseType: 'PROFESSIONAL' }} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Durée de chaque reconduction (mois)'), { target: { value: '24' } });
    expect(screen.getByText(/durée de reconduction \(24 mois\).*36 mois/)).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ renewalTermMonths: 24 }));
    expect(screen.getByText('Clause résolutoire de plein droit')).toBeInTheDocument();
  });

  it('masque la clause résolutoire hors professionnel', () => {
    render(<Wrapper initial={{ leaseType: 'HABITATION' }} />);
    expect(screen.queryByText('Clause résolutoire de plein droit')).not.toBeInTheDocument();
  });

  it('désactive les champs en lecture seule', () => {
    render(<LeaseEndingTermsForm value={{ leaseType: 'HABITATION' }} onChange={() => {}} readOnly />);
    expect(screen.getByLabelText('Durée (mois)')).toBeDisabled();
  });
});
