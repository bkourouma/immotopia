import { useRef, useState } from 'react';
import { AutoComplete, Input } from 'antd';
import contactSearchService from '../../services/contact-search.service';

interface SuggestionInputProps {
  tenantId?: string;
  /** Champ connu de la route de suggestions (city, district, profession...). */
  field: string;
  placeholder: string;
  value?: string;
  onChange: (value: string | undefined) => void;
}

/** Saisie libre qui propose les valeurs déjà présentes dans les contacts de l'agence. */
export function SuggestionInput({ tenantId, field, placeholder, value, onChange }: SuggestionInputProps) {
  const [options, setOptions] = useState<{ value: string }[]>([]);
  const sequence = useRef(0);

  const load = async (query: string) => {
    if (!tenantId) return;
    const current = ++sequence.current;
    try {
      const values = await contactSearchService.getSuggestions(tenantId, field, query || undefined);
      if (current === sequence.current) setOptions(values.map(v => ({ value: v })));
    } catch {
      // Les suggestions sont une aide : en cas d'échec, la saisie libre reste possible.
      if (current === sequence.current) setOptions([]);
    }
  };

  return (
    <AutoComplete
      style={{ width: '100%' }}
      options={options}
      value={value ?? ''}
      onChange={next => onChange(next || undefined)}
      onSearch={query => void load(query)}
      onFocus={() => void load(value ?? '')}
    >
      <Input placeholder={placeholder} aria-label={placeholder} />
    </AutoComplete>
  );
}
